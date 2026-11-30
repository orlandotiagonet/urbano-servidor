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
let dados = { passageiros: [], motoristas: [], corridas: [], config: null };
const CONFIG_PADRAO = {
  tarifaBase: 2500,
  precoPorKm: 500,
  tarifaMinima: 2500,
  kmIncluido: 3,
  comissao: 10,
  precosCategoria: { Economico: 2500, Conforto: 4500, XL: 6500, Premium: 9000 }
};
try {
  if (fs.existsSync(ARQ)) {
    const lido = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
    dados.passageiros = Array.isArray(lido.passageiros) ? lido.passageiros : [];
    dados.motoristas = Array.isArray(lido.motoristas) ? lido.motoristas : [];
    dados.corridas = Array.isArray(lido.corridas) ? lido.corridas : [];
    if (lido.config && typeof lido.config === 'object') dados.config = lido.config;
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
  if (q.status) out = out.filter(x => String(x.status || x.estado || x.fase || '') === q.status);
  if (q.online !== undefined) {
    const quer = String(q.online) === 'true';
    out = out.filter(x => (x.online === true || x.online === 'true' || x.online === 1) === quer);
  }
  return out;
}
function lista(tipo) { return dados[tipo]; }
function criar(tipo, corpo) {
  const item = { ...corpo };
  // Corrida nova: se vier km ou coordenadas, o servidor calcula o preco e grava-o
  if (tipo === 'corridas') {
    let km = Number(item.km ?? item.distanciaKm ?? item.distancia);
    if (!km && item.origemLat && item.destinoLat) {
      const d = distanciaKm(item.origemLat, item.origemLng, item.destinoLat, item.destinoLng);
      if (d != null) km = d;
    }
    if (km) {
      item.distanciaKm = km;
      const cat = item.categoria || item.tipo || 'Economico';
      const calc = calcularPreco(cat, km);
      item.preco = calc.preco;
      item.comissao = calc.comissao;
      item.motoristaRecebe = calc.motoristaRecebe;
      item.precos = calcularTodosPrecos(km);
    }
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
      Object.assign(ex, item, { id: idAntigo });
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
  const item = dados[tipo].find(x => String(x.id) === String(id));
  if (!item) return null;
  Object.assign(item, corpo, { id: item.id });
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
  app.get('/' + tipo, (req, res) => res.json(filtrar(lista(tipo), req.query)));
  app.post('/' + tipo, (req, res) => res.json(criar(tipo, req.body || {})));
  app.put('/' + tipo + '/:id', (req, res) => {
    const at = atualizar(tipo, req.params.id, req.body || {});
    if (!at) return res.status(404).json({ erro: 'Nao encontrado' });
    res.json(at);
  });
  app.delete('/' + tipo + '/:id', (req, res) => {
    if (!apagar(tipo, req.params.id)) return res.status(404).json({ erro: 'Nao encontrado' });
    res.json({ ok: true });
  });
}

// ---------- PRECOS POR DISTANCIA (Servidor calcula, Admin edita, Apps usam) ----------
// Formula: preco = max(tarifaMinima, precoBaseDaCategoria + precoPorKm * kmAcimaDoIncluido)
// Ex: Economico, 8 km -> 2500 + 500 x (8-3) = 5000 Kz
function configAtual() {
  const c = dados.config || {};
  const base = CONFIG_PADRAO;
  return {
    tarifaBase: Number(c.tarifaBase ?? base.tarifaBase) || base.tarifaBase,
    precoPorKm: Number(c.precoPorKm ?? base.precoPorKm) || base.precoPorKm,
    tarifaMinima: Number(c.tarifaMinima ?? base.tarifaMinima) || base.tarifaMinima,
    kmIncluido: Number(c.kmIncluido ?? base.kmIncluido) || base.kmIncluido,
    comissao: Number(c.comissao ?? base.comissao) || 0,
    precosCategoria: { ...base.precosCategoria, ...(c.precosCategoria || {}) }
  };
}
function distanciaKm(lat1, lng1, lat2, lng2) {
  const a = [lat1, lng1, lat2, lng2].map(Number);
  if (a.some(isNaN)) return null;
  const R = 6371;
  const dLat = (a[2] - a[0]) * Math.PI / 180;
  const dLng = (a[3] - a[1]) * Math.PI / 180;
  const s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * Math.PI / 180) * Math.cos(a[2] * Math.PI / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)) * 10) / 10;
}
function calcularPreco(categoria, km) {
  const cfg = configAtual();
  const k = Math.max(0, Number(km) || 0);
  const base = Number(cfg.precosCategoria[categoria] ?? cfg.tarifaBase) || cfg.tarifaBase;
  const extra = Math.max(0, k - cfg.kmIncluido) * cfg.precoPorKm;
  const preco = Math.max(cfg.tarifaMinima, Math.round(base + extra));
  const comissao = Math.round(preco * cfg.comissao / 100);
  return { categoria, km: k, preco, comissao, motoristaRecebe: preco - comissao };
}
function calcularTodosPrecos(km) {
  const cfg = configAtual();
  const out = {};
  for (const cat of Object.keys(cfg.precosCategoria)) out[cat] = calcularPreco(cat, km);
  return out;
}
// GET /config -> tarifas atuais (Admin + Apps leem daqui, sempre atualizadas)
app.get('/config', (req, res) => res.json(configAtual()));
// POST /config -> Admin grava novas tarifas (as Apps passam a usa-las logo a seguir)
app.post('/config', (req, res) => {
  const b = req.body || {};
  const atual = dados.config || {};
  dados.config = { ...atual, ...b, precosCategoria: { ...(atual.precosCategoria || {}), ...(b.precosCategoria || {}) } };
  guardar();
  res.json(configAtual());
});
// GET /calcular-preco?km=8  OU  ?origemLat=..&origemLng=..&destinoLat=..&destinoLng..
// -> preco por categoria, calculado no momento
app.get('/calcular-preco', (req, res) => {
  let km = Number(req.query.km);
  if (!km && req.query.origemLat) {
    const d = distanciaKm(req.query.origemLat, req.query.origemLng, req.query.destinoLat, req.query.destinoLng);
    if (d != null) km = d;
  }
  if (!km) return res.status(400).json({ erro: 'Manda ?km= ou as coordenadas origem/destino' });
  const cat = req.query.categoria;
  if (cat) return res.json(calcularPreco(cat, km));
  res.json({ km, precos: calcularTodosPrecos(km) });
});

rotas('passageiros');
rotas('motoristas');
rotas('corridas');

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
