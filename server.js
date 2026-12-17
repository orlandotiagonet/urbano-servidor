// URBANO - Servidor (API) - fala com o Admin + App do Motorista + App do Passageiro
// Endpoints que o Admin usa:
//   GET /passageiros | POST /passageiros | PUT /passageiros/:id | DELETE /passageiros/:id
//   GET /motoristas  | POST /motoristas  | PUT /motoristas/:id  | DELETE /motoristas/:id
//   GET /corridas    | POST /corridas    | PUT /corridas/:id    | DELETE /corridas/:id
// Regras do Admin:
//   Online  = motorista/passageiro com online=true OU estado/status = online, activo, ativo, ligado, disponivel
//   Corrida = status pedido | decorrer | fim
//   Motorista novo entra como status "Pendente" ate o Admin aprovar
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const ARQ = path.join(__dirname, 'urbano_dados.json');
// Tarifas padrao = as mesmas do Admin (Tarifas V42). O Admin grava aqui via POST /config.
// Preco = base + (porKm x km) + (porMin x minutos). Minutos estimados: km x 2.4 (media 25 km/h em Luanda).
const TARIFAS_PADRAO = {
  base: 1500, porKm: 250, porMin: 120, comissao: 15, distMin: 2, durMin: 5,
  dinamica: false, noturna: false, pico: false, clima: false,
  veiculos: [
    { nome: 'Económico', base: 1500, km: 250, min: 120 },
    { nome: 'Conforto', base: 2500, km: 350, min: 150 },
    { nome: 'XL', base: 3500, km: 500, min: 180 },
    { nome: 'Premium', base: 4500, km: 650, min: 220 }
  ],
  regras: [], zonas: [{ nome: 'Luanda — Zona Central', extra: 0 }]
};
let dados = { passageiros: [], motoristas: [], corridas: [], suporte: [], notificacoes: [], config: TARIFAS_PADRAO };
try {
  if (fs.existsSync(ARQ)) {
    const lido = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
    dados.passageiros = Array.isArray(lido.passageiros) ? lido.passageiros : [];
    dados.motoristas = Array.isArray(lido.motoristas) ? lido.motoristas : [];
    dados.corridas = Array.isArray(lido.corridas) ? lido.corridas : [];
    dados.suporte = Array.isArray(lido.suporte) ? lido.suporte : [];
    dados.notificacoes = Array.isArray(lido.notificacoes) ? lido.notificacoes : [];
    dados.config = (lido.config && typeof lido.config === 'object') ? { ...TARIFAS_PADRAO, ...lido.config } : TARIFAS_PADRAO;
  }
} catch (e) { console.log('A comecar com dados vazios'); }

function guardar() {
  try { fs.writeFileSync(ARQ, JSON.stringify(dados)); } catch (e) { console.log('Nao consegui guardar:', e.message); }
}
function novoId() { return Date.now().toString(36) + Math.floor(Math.random() * 1000000).toString(36); }
function tel(v) { return String(v == null ? '' : v).replace(/[^0-9]/g, ''); }

// Filtros: ?telefone=923...  ?status=Aprovado  ?online=true
function filtrar(lista, q) {
  let out = lista.slice();
  if (q.telefone) out = out.filter(x => tel(x.telefone) === tel(q.telefone));
  if (q.status) out = out.filter(x => String(x.status || '') === q.status);
  if (q.online !== undefined) {
    const quer = String(q.online) === 'true';
    out = out.filter(x => (x.online === true || x.online === 'true' || x.online === 1) === quer);
  }
  return out;
}
function lista(tipo) { return dados[tipo]; }
// FIX8: respostas leves - sem fotos base64 (3,5 MB -> poucos KB)
function leve(item){ if(!item||typeof item!=='object') return item; const o={}; for(const k of Object.keys(item)){ const v=item[k]; if(typeof v==='string' && v.length>5000) continue; o[k]=v; } return o; }
function leveLista(lista){ return (lista||[]).map(leve); }

// Calcula o preco pela distancia. categoria = nome do veiculo (Económico, Conforto, XL, Premium)
function calcularPreco(km, categoria) {
  const cfg = dados.config || TARIFAS_PADRAO;
  const veiculos = Array.isArray(cfg.veiculos) ? cfg.veiculos : TARIFAS_PADRAO.veiculos;
  const v = veiculos.find(x => String(x.nome).toLowerCase() === String(categoria || 'Económico').toLowerCase()) || veiculos[0];
  const kmNum = Math.max(0, Number(km) || 0);
  const kmCobrado = Math.max(kmNum, Number(cfg.distMin) || 0);
  const minutos = Math.max(Number(cfg.durMin) || 0, Math.round(kmNum * 2.4));
  let preco = Number(v.base || 0) + Number(v.km || 0) * kmCobrado + Number(v.min || 0) * minutos;
  preco = Math.max(Number(v.base || 0), Math.round(preco / 50) * 50); // arredonda aos 50 Kz
  return { km: Math.round(kmNum * 10) / 10, minutos, categoria: v.nome, preco };
}

function criar(tipo, corpo) {
  const item = { ...corpo };
  // Corrida com distancia: o preco e sempre recalculado no servidor pelas tarifas do Admin
  if (tipo === 'corridas' && Number(corpo.km) > 0) {
    const c = calcularPreco(corpo.km, corpo.categoria);
    item.km = c.km; item.minutos = c.minutos; item.preco = c.preco;
  }
  if (!item.id) item.id = novoId();
  if (!item.criadoEm) item.criadoEm = new Date().toISOString();
  // Motorista novo entra sempre como Pendente (o Admin aprova depois)
  if (tipo === 'motoristas' && !item.status) item.status = 'Pendente';
  // Nao duplicar pelo telefone: se o telefone ja existe, atualiza em vez de criar outro
  const t = tel(item.telefone);
  if (t) {
    const ex = dados[tipo].find(x => tel(x.telefone) === t);
    if (ex) {
      const idAntigo = ex.id;
      // NUNCA apagar uma aprovacao: se ja estava Aprovado/Ativo e o novo registo
      // vem como Pendente (ou sem status), mantem o status antigo.
      const statusAntigo = String(ex.status || '');
      const statusNovo = String(item.status || '');
      const aprovado = ['aprovado', 'aprovada', 'ativo', 'active', 'approved'].includes(statusAntigo.toLowerCase());
      const voltaPendente = statusNovo === '' || ['pendente', 'pending', 'aguardando', 'aguardar', 'nova'].includes(statusNovo.toLowerCase());
      Object.assign(ex, item, { id: idAntigo });
      if (tipo === 'motoristas' && aprovado && voltaPendente) ex.status = statusAntigo;
      if (tipo === 'motoristas' && !item.status) ex.status = ex.status || 'Pendente';
      guardar();
      return ex;
    }
  }
  dados[tipo].push(item);
  guardar();
  return item;
}
function atualizar(tipo, id, corpo) {
  const item = dados[tipo].find(x => String(x.id) === String(id) || tel(x.telefone) === tel(id));
  if (!item) return null;
  const statusAntigo = String(item.status || '');
  const statusNovo = String(corpo.status || '');
  const aprovado = ['aprovado', 'aprovada', 'ativo', 'active', 'approved'].includes(statusAntigo.toLowerCase());
  const voltaPendente = statusNovo !== '' && ['pendente', 'pending', 'aguardando', 'aguardar', 'nova'].includes(statusNovo.toLowerCase());
  Object.assign(item, corpo, { id: item.id });
  // PUT nunca pode voltar um motorista aprovado para Pendente
  if (tipo === 'motoristas' && aprovado && voltaPendente) item.status = statusAntigo;
  guardar();
  return item;
}
function apagar(tipo, id) {
  const antes = dados[tipo].length;
  dados[tipo] = dados[tipo].filter(x => String(x.id) !== String(id));
  if (dados[tipo].length !== antes) guardar();
  return dados[tipo].length !== antes;
}
function rotas(tipo) {
  app.get('/' + tipo, (req, res) => { const out = filtrar(lista(tipo), req.query); res.json(req.query.leve === '1' ? leveLista(out) : out); });
  app.post('/' + tipo, (req, res) => res.json(leve(criar(tipo, req.body || {}))));
  app.put('/' + tipo + '/:id', (req, res) => {
    const at = atualizar(tipo, req.params.id, req.body || {});
    if (!at) return res.status(404).json({ erro: 'Nao encontrado' });
    res.json(leve(at));
  });
  app.delete('/' + tipo + '/:id', (req, res) => {
    if (!apagar(tipo, req.params.id)) return res.status(404).json({ erro: 'Nao encontrado' });
    res.json({ ok: true });
  });
}
// Tarifas: o Admin grava aqui, a App do Passageiro le daqui
app.get('/config', (req, res) => res.json(dados.config || TARIFAS_PADRAO));
app.post('/config', (req, res) => {
  dados.config = { ...TARIFAS_PADRAO, ...(req.body || {}) };
  guardar();
  res.json(dados.config);
});
app.get('/tarifas', (req, res) => res.json(dados.config || TARIFAS_PADRAO));
// Preco automatico pela distancia: /calcular-preco?km=7.5&categoria=Económico
app.get('/calcular-preco', (req, res) => res.json(calcularPreco(req.query.km, req.query.categoria)));

// GET /motoristas/924164109 -> devolve o motorista desse telefone (a App do Motorista usa isto para ver se foi aprovado)
app.get('/motoristas/:telefone', (req, res) => {
  const m = dados.motoristas.find(x => tel(x.telefone) === tel(req.params.telefone) || String(x.id) === String(req.params.telefone));
  if (!m) return res.status(404).json({ erro: 'Motorista nao encontrado' });
  res.json({ motorista: req.query.leve === '1' ? leve(m) : m });
});
app.get('/passageiros/:telefone', (req, res) => {
  const p = dados.passageiros.find(x => tel(x.telefone) === tel(req.params.telefone) || String(x.id) === String(req.params.telefone));
  if (!p) return res.status(404).json({ erro: 'Passageiro nao encontrado' });
  res.json({ passageiro: p });
});
// POST /motoristas/online -> a App do Motorista marca online/offline pelo telefone
app.post('/motoristas/online', (req, res) => {
  const corpo = req.body || {};
  const m = dados.motoristas.find(x => tel(x.telefone) === tel(corpo.telefone));
  if (!m) return res.status(404).json({ erro: 'Motorista nao encontrado' });
  m.online = corpo.online === true || corpo.online === 'true';
  m.estado = m.online ? 'online' : 'offline';
  if (corpo.lat != null) m.lat = Number(corpo.lat);
  if (corpo.lng != null) m.lng = Number(corpo.lng);
  m.gpsEm = new Date().toISOString();
  guardar();
  res.json({ ok: true, online: m.online, estado: m.estado, lat: m.lat, lng: m.lng });
});

rotas('passageiros');
rotas('motoristas');
rotas('corridas');
rotas('suporte');
rotas('notificacoes');

// Saude do servidor (para veres se esta no ar)
app.get('/', (req, res) => res.json({
  ok: true,
  app: 'URBANO servidor',
  passageiros: dados.passageiros.length,
  motoristas: dados.motoristas.length,
  corridas: dados.corridas.length
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('URBANO servidor a correr na porta ' + PORT));
