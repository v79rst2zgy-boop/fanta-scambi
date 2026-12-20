import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

dotenv.config();
const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TOKEN = process.env.SPORTMONKS_API_TOKEN;
const LEAGUE_ID = process.env.SPORTMONKS_SERIE_A_LEAGUE_ID || '384';
const BASE = 'https://api.sportmonks.com/v3/football';
const STORE = path.join(root, 'data');
const HISTORY_FILE = path.join(STORE, 'history.json');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(root, 'public')));

const defaultScoring = { goalGK:6, goalDEF:5, goalMID:4, goalATT:3, assist:1, yellow:-0.5, red:-1, ownGoal:-2, penaltyMiss:-3, cleanSheetGK:1, cleanSheetDEF:1 };
let seasonCache = { value:null, at:0 };
let typesCache = { value:null, at:0 };
const playerCache = new Map();
const CACHE_MS = 5 * 60 * 1000;

async function provider(pathname, params={}) {
  if (!TOKEN || TOKEN === 'INSERISCI_LA_TUA_CHIAVE') { const e = new Error('API_TOKEN_MISSING'); e.status=503; throw e; }
  const url = new URL(BASE + pathname);
  for (const [k,v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  // Sportmonks accepts the token in the query string; it never reaches the browser.
  url.searchParams.set('api_token', TOKEN);
  const response = await fetch(url, { headers:{ Accept:'application/json' }, signal:AbortSignal.timeout(15000) });
  const body = await response.json().catch(()=>({}));
  if (!response.ok) { const e=new Error(body?.message || `Sportmonks HTTP ${response.status}`); e.status=response.status; e.provider=body; throw e; }
  return body;
}
function sendError(res,e) {
  const status = e.status || 502;
  const msg = e.message === 'API_TOKEN_MISSING' ? 'Chiave Sportmonks non configurata. Copia .env.example in .env e inserisci il token.' : e.message;
  res.status(status).json({ error:msg, provider:e.provider?.message || null });
}
async function activeSeason() {
  if (seasonCache.value && Date.now()-seasonCache.at<CACHE_MS*12) return seasonCache.value;
  const data = await provider(`/leagues/${encodeURIComponent(LEAGUE_ID)}`, { include:'seasons' });
  const seasons=data?.data?.seasons || [];
  const now=new Date();
  const current=seasons.find(s=>s.is_current===true) || seasons.find(s=>s.start && s.end && new Date(s.start)<=now && new Date(s.end)>=now) || [...seasons].sort((a,b)=>new Date(b.start||0)-new Date(a.start||0))[0];
  if (!current?.id) throw new Error('La stagione attiva della Serie A non è presente nel piano/API. Controlla l’ID lega e la copertura del tuo abbonamento.');
  seasonCache={value:current,at:Date.now()}; return current;
}
function normalizeName(x) { return String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim(); }
function numeric(value) { if (value && typeof value==='object') value=value.total ?? value.value ?? null; if(value===null || value===undefined || value==='') return null; const n=Number(value); return Number.isFinite(n)?n:null; }
function statIndex(stat) {
  const out={};
  for (const d of stat?.details || []) {
    const key=normalizeName(d.type?.developer_name || d.type?.name || d.type?.code || '');
    if(key) out[key]=numeric(d.value);
  }
  return out;
}
function findStat(index, aliases) { for(const [key,value] of Object.entries(index)) if(aliases.some(a=>key===a || key.includes(a))) return value; return null; }
function positionGroup(p) {
  const x=normalizeName(p?.position?.name || p?.detailed_position?.name || '');
  if(x.includes('goalkeeper')||x==='keeper'||x.includes('portiere')) return 'POR';
  if(x.includes('defend')||x.includes('back')||x.includes('difens')) return 'DIF';
  if(x.includes('midfield')||x.includes('centrocamp')) return 'CEN';
  if(x.includes('forward')||x.includes('attac')||x.includes('striker')) return 'ATT';
  return 'ND';
}
async function getPlayer(id, force=false) {
  const cacheKey=String(id); const cached=playerCache.get(cacheKey);
  if(!force && cached && Date.now()-cached.at<CACHE_MS) return cached.value;
  const season=await activeSeason();
  const data=await provider(`/players/${encodeURIComponent(id)}`, {
    include:'statistics.details.type;position;detailedPosition;teams.team;sidelined;sidelined.type',
    filters:`playerStatisticSeasons:${season.id}`
  });
  const p=data?.data; if(!p) {const e=new Error('Calciatore non trovato.');e.status=404;throw e;}
  const stat=(p.statistics||[]).find(s=>String(s.season_id)===String(season.id)) || p.statistics?.[0] || {};
  const idx=statIndex(stat);
  const teams=(p.teams||[]).map(t=>t.team?.name||t.name).filter(Boolean);
  const sidelined=(p.sidelined||[]).filter(s=>!s.end_date || new Date(s.end_date)>=new Date()).map(s=>({ type:s.type?.name||s.type?.developer_name||'Indisponibilità', start:s.start_date||null, end:s.end_date||null, completed:s.completed ?? null }));
  const player={id:p.id,name:p.display_name||p.common_name||p.name,image:p.image_path||null,position:p.position?.name||p.detailed_position?.name||null,role:positionGroup(p),team:teams[0]||null,teams};
  const metrics={
    appearances:numeric(stat.appearances) ?? findStat(idx,['appearances','matches played']),
    starts:findStat(idx,['starts','lineups','starting appearances']),
    minutes:numeric(stat.minutes) ?? findStat(idx,['minutes played','minutes']),
    goals:findStat(idx,['goals']), assists:findStat(idx,['assists']), yellow:findStat(idx,['yellow cards','yellowcards']), red:findStat(idx,['red cards','redcards']),
    ownGoals:findStat(idx,['own goals','owngoals']), penaltiesMissed:findStat(idx,['penalties missed','penalty missed']), cleanSheets:findStat(idx,['clean sheets','cleansheets']),
    rating:findStat(idx,['rating','average rating']),
  };
  const value={player,season:{id:season.id,name:season.name,start:season.start,end:season.end},metrics,sidelined,source:'Sportmonks Football API v3',updatedAt:new Date().toISOString(),availableStatisticTypes:Object.keys(idx)};
  playerCache.set(cacheKey,{value,at:Date.now()}); return value;
}
function scorePlayer(p,rules) {
  const m=p.metrics, role=p.player.role;
  const goalKey=role==='POR'?'goalGK':role==='DIF'?'goalDEF':role==='CEN'?'goalMID':'goalATT';
  const known=[]; let points=0;
  const add=(key,weight)=>{if(m[key]!==null && m[key]!==undefined){points+=m[key]*weight;known.push(key);}};
  add('goals',rules[goalKey]); add('assists',rules.assist); add('yellow',rules.yellow); add('red',rules.red); add('ownGoals',rules.ownGoal); add('penaltiesMissed',rules.penaltyMiss);
  if(role==='POR') add('cleanSheets',rules.cleanSheetGK); else if(role==='DIF') add('cleanSheets',rules.cleanSheetDEF);
  const avgMinutes=m.appearances>0 && m.minutes!==null ? Math.round(m.minutes/m.appearances) : null;
  return {player:p.player,metrics:m,bonusMalusPoints:Number(points.toFixed(2)),avgMinutes,availability:p.sidelined.length?'segnalazione presente':'nessuna segnalazione restituita',sidelined:p.sidelined,coverage:known.length,knownMetrics:known,missingMetrics:['voto medio/fantavoto','rigori calciati e trasformati','assist secondo regolamento','titolare previsto','ultime 5 partite','calendario futuro'].filter(k=>!known.includes(k)),source:p.source,updatedAt:p.updatedAt};
}
async function readHistory(){try{return JSON.parse(await fs.readFile(HISTORY_FILE,'utf8'));}catch{return [];}}
async function writeHistory(rows){await fs.mkdir(STORE,{recursive:true});await fs.writeFile(HISTORY_FILE,JSON.stringify(rows.slice(0,100),null,2));}

app.get('/api/health',(_req,res)=>res.json({ok:true,configured:!!TOKEN&&TOKEN!=='INSERISCI_LA_TUA_CHIAVE',provider:'Sportmonks Football API v3',competition:'Serie A',season:seasonCache.value?.name||null,mode:!!TOKEN?'live':'not-configured',timestamp:new Date().toISOString()}));
app.get('/api/season',async(_req,res)=>{try{const s=await activeSeason();res.json({id:s.id,name:s.name,start:s.start,end:s.end});}catch(e){sendError(res,e);}});
app.get('/api/players/search',async(req,res)=>{try{const q=String(req.query.q||'').trim();if(q.length<2)return res.json({data:[]});const payload=await provider(`/players/search/${encodeURIComponent(q)}`,{per_page:20,include:'teams;position'});const data=(payload?.data||[]).map(p=>({id:p.id,name:p.display_name||p.common_name||p.name,image:p.image_path||null,position:p.position?.name||null,teams:(p.teams||[]).map(x=>x.team?.name||x.name).filter(Boolean)}));res.json({data,source:'Sportmonks',season:(await activeSeason()).name});}catch(e){sendError(res,e);}});
app.get('/api/players/:id',async(req,res)=>{try{res.json(await getPlayer(req.params.id,req.query.refresh==='1'));}catch(e){sendError(res,e);}});
app.get('/api/settings',(_req,res)=>res.json({scoring:defaultScoring,notes:'Valori predefiniti modificabili per la lega. Verifica il regolamento prima dell’uso.'}));
app.post('/api/analyze',async(req,res)=>{try{
  const {giveId,getId,scoring={}}=req.body||{};if(!giveId||!getId)return res.status(400).json({error:'Seleziona entrambi i calciatori.'});if(String(giveId)===String(getId))return res.status(400).json({error:'Seleziona due calciatori diversi.'});
  const rules={...defaultScoring};for(const [k,v] of Object.entries(scoring)){if(k in rules && Number.isFinite(Number(v)))rules[k]=Number(v);}
  const [a,b]=await Promise.all([getPlayer(giveId),getPlayer(getId)]);const give=scorePlayer(a,rules),receive=scorePlayer(b,rules);
  const delta=Number((receive.bonusMalusPoints-give.bonusMalusPoints).toFixed(2));
  const sufficient=give.coverage>=3&&receive.coverage>=3&&give.metrics.appearances!==null&&receive.metrics.appearances!==null;
  const verdict=!sufficient?'DA VALUTARE':delta>1.5?'FAVOREVOLE':delta< -1.5?'SFAVOREVOLE':'PARI';
  const result={id:crypto.randomUUID(),createdAt:new Date().toISOString(),season:a.season,verdict,delta,give,receive,scoring:rules,confidence:sufficient?'bassa':'insufficiente',disclaimer:'Indicatore parziale: considera soltanto le statistiche disponibili nel feed e i bonus/malus configurati. Non equivale alla fantamedia ufficiale e non include tutte le variabili necessarie per un consiglio definitivo.',missingData:[...new Set([...give.missingMetrics,...receive.missingMetrics])],source:'Sportmonks Football API v3'};
  const rows=await readHistory();rows.unshift({id:result.id,createdAt:result.createdAt,season:result.season.name,verdict,delta,give:give.player.name,receive:receive.player.name});await writeHistory(rows);
  res.json(result);
}catch(e){sendError(res,e);}});
app.get('/api/history',async(_req,res)=>res.json({data:await readHistory()}));
app.delete('/api/history',async(_req,res)=>{await writeHistory([]);res.json({ok:true});});
app.get('/api/diagnostics',async(_req,res)=>{try{const season=await activeSeason();res.json({ok:true,provider:'Sportmonks',leagueId:LEAGUE_ID,season:{id:season.id,name:season.name},tokenConfigured:true,checkedAt:new Date().toISOString(),note:'La copertura effettiva dei singoli campi dipende dal piano e dalla risposta API.'});}catch(e){sendError(res,e);}});
app.listen(PORT,()=>console.log(`Fanta Scambi attivo su http://localhost:${PORT}`));
