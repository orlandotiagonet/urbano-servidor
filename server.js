// URBANO - Servidor V2 (API) - liga Admin + App Motorista + App Passageiro
// Mantem TODOS os endpoints antigos (GET/POST/PUT/DELETE /passageiros, /motoristas, /corridas)
// NOVO: /config (tarifas, comissao, regras) | /avaliacoes | /notificacoes | /stats
//        /preco (calcula preco) | acoes da corrida: aceitar, cheguei, iniciar (PIN), terminar, cancelar
// Tarifa: P = B + (D x K) + (T x M), com minimo. Comissao padrao 15%.
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

const ARQ = path.join(__dirname, 'urbano_dados.json');
let dados = { passageiros: [], motoristas: [], corridas: [], avaliacoes: [], notificacoes: [] };
let config = {
  tarifaBase: 1000, precoPorKm: 350, precoPorMin: 50, tarifaMinima: 2000,
  taxaCancelamento: 500, taxaEspera: 0, tarifaNocturna: 1.0, multiplicadorProcura: 1.0,
  comissao: 15, raioInicialKm: 3, tempoAceitarSeg: 15, raioExpansaoKm: 5, segundaExpansaoKm: 8,
  precosCategoria: { Economico: 2500, Conforto: 4500, XL: 6000, Premium: 8000 },
  nomeApp: 'URBANO', cidade: 'Luanda', pais: 'Angola', slogan: 'Chame, Viaje, Chegue Bem'
};
try {
  if (fs.existsSync(ARQ)) {
    const lido = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
    dados.passageiros = Array.isArray(lido.passageiros) ? lido.passageiros : [];
    dados.motoristas = Array.isArray(lido.motoristas) ? lido.motoristas : [];
    dados.corridas = Array.isArray(lido.corridas) ? lido.corridas : [];
    dados.avaliacoes = Array.isArray(lido.avaliacoes) ? lido.avaliacoes : [];
    dados.notificacoes = Array.isArray(lido.notificacoes) ? lido.notificacoes : [];
    if (lido.config && typeof lido.config === 'object') config = { ...config, ...lido.config };
  }
} catch (e) { console.log('A comecar com dados vazios'); }

function guardar() {
  try { fs.writeFileSync(ARQ, JSON.stringify({ ...dados, config })); } catch (e) { console.log('Nao consegui guardar:', e.message); }
}
function novoId() { return Date.now().toString(36) + Math.floor(Math.random() * 1000000).toString(36); }
function tel(v) { return String(v == null ? '' : v).replace(/[^0-9]/g, ''); }
function num(v, padrao) { const n = Number(v); return isNaN(n) ? padrao : n; }

// ---- Calculo de preco: P = B + (D x K) + (T x M), com tarifa minima ----
function calcularPreco(distKm, tempoMin, categoria) {
  const d = num(distKm, 0), t = num(tempoMin, 0);
  let p = config.tarifaBase + (d * config.precoPorKm) + (t * config.precoPorMin);
  if (config.precosCategoria && config.precosCategoria[categoria]) p = Math.max(p, config.precosCategoria[categoria]);
  if (p < config.tarifaMinima) p = config.tarifaMinima;
  return Math.round(p * (config.multiplicadorProcura || 1));
}
function comissaoDe(valor) { return Math.round(valor * (config.comissao || 15) / 100); }

// ---- Filtros: ?telefone=923... ?status=Aprovado ?online=true ----
function filtrar(lista, q) {
  let out = lista.slice();
  if (q.telefone) out = out.filter(x => tel(x.telefone) === tel(q.telefone));
  if (q.status) out = out.filter(x => String(x.status || '') === q.status);
  if (q.estado) out = out.filter(x => String(x.estado || '') === q.estado);
  if (q.motorista_id) out = out.filter(x => String(x.motoristaId || x.motorista_id || '') === String(q.motorista_id));
  if (q.passageiro_id) out = out.filter(x => String(x.passageiroId || x.passageiro_id || '') === String(q.passageiro_id));
  if (q.online !== undefined) {
    const quer = String(q.online) === 'true';
    out = out.filter(x => (x.online === true || x.online === 'true' || x.online === 1) === quer);
  }
  return out;
}
function criar(tipo, corpo) {
  const item = { ...corpo };
  if (!item.id) item.id = novoId();
  if (!item.criadoEm) item.criadoEm = new Date().toISOString();
  if (tipo === 'motoristas' && !item.status) item.status = 'Pendente';
  const t = tel(item.telefone);
  if (t && (tipo === 'motoristas' || tipo === 'passageiros')) {
    const ex = dados[tipo].find(x => tel(x.telefone) === t);
    if (ex) { const idAntigo = ex.id; Object.assign(ex, item, { id: idAntigo }); guardar(); return ex; }
  }
  dados[tipo].push(item); guardar(); return item;
}
function atualizar(tipo, id, corpo) {
  const item = dados[tipo].find(x => String(x.id) === String(id));
  if (!item) return null;
  Object.assign(item, corpo, { id: item.id }); guardar(); return item;
}
function apagar(tipo, id) {
  const antes = dados[tipo].length;
  dados[tipo] = dados[tipo].filter(x => String(x.id) !== String(id));
  if (dados[tipo].length !== antes) guardar();
  return dados[tipo].length !== antes;
}
function rotas(tipo) {
  app.get('/' + tipo, (req, res) => res.json(filtrar(dados[tipo], req.query)));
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
rotas('passageiros');
rotas('motoristas');
rotas('corridas');
rotas('avaliacoes');
rotas('notificacoes');

// ---- Config (tarifas, comissao, regras) - o Admin edita, as apps leem ----
app.get('/config', (req, res) => res.json(config));
app.put('/config', (req, res) => { config = { ...config, ...(req.body || {}) }; guardar(); res.json(config); });

// ---- Preco estimado ----
app.get('/preco', (req, res) => {
  const preco = calcularPreco(req.query.distancia, req.query.tempo, req.query.categoria);
  res.json({ preco, comissao: comissaoDe(preco), motoristaRecebe: preco - comissaoDe(preco), moeda: 'Kz' });
});

// ---- Acoes da corrida ----
function corridaPorId(id) { return dados.corridas.find(x => String(x.id) === String(id)); }
app.post('/corridas/:id/aceitar', (req, res) => {
  const c = corridaPorId(req.params.id);
  if (!c) return res.status(404).json({ erro: 'Corrida nao encontrada' });
  if (c.estado && c.estado !== 'pedido' && c.estado !== 'procurar') return res.status(409).json({ erro: 'Corrida ja foi aceite por outro motorista' });
  c.estado = 'aceite'; c.motoristaId = req.body.motoristaId || c.motoristaId; c.motoristaNome = req.body.motoristaNome || c.motoristaNome;
  c.carro = req.body.carro || c.carro; c.matricula = req.body.matricula || c.matricula;
  c.codigoPin = String(Math.floor(1000 + Math.random() * 9000)); guardar(); res.json(c);
});
app.post('/corridas/:id/cheguei', (req, res) => {
  const c = corridaPorId(req.params.id);
  if (!c) return res.status(404).json({ erro: 'Corrida nao encontrada' });
  c.estado = 'cheguei'; guardar(); res.json(c);
});
app.post('/corridas/:id/iniciar', (req, res) => {
  const c = corridaPorId(req.params.id);
  if (!c) return res.status(404).json({ erro: 'Corrida nao encontrada' });
  if (c.codigoPin && String(req.body.pin) !== String(c.codigoPin)) return res.status(403).json({ erro: 'PIN errado' });
  c.estado = 'decorrer'; c.inicioEm = new Date().toISOString(); guardar(); res.json(c);
});
app.post('/corridas/:id/terminar', (req, res) => {
  const c = corridaPorId(req.params.id);
  if (!c) return res.status(404).json({ erro: 'Corrida nao encontrada' });
  const preco = req.body.preco ? num(req.body.preco, 0) : calcularPreco(req.body.distancia, req.body.tempo, c.categoria);
  const com = comissaoDe(preco);
  c.estado = 'concluida'; c.preco = preco; c.comissao = com; c.motoristaRecebe = preco - com;
  c.distancia = req.body.distancia != null ? req.body.distancia : c.distancia;
  c.fimEm = new Date().toISOString(); guardar(); res.json(c);
});
app.post('/corridas/:id/cancelar', (req, res) => {
  const c = corridaPorId(req.params.id);
  if (!c) return res.status(404).json({ erro: 'Corrida nao encontrada' });
  c.estado = 'cancelada'; c.motivoCancelamento = req.body.motivo || ''; c.taxaCancelamento = config.taxaCancelamento || 0;
  guardar(); res.json(c);
});

// ---- Estatisticas para o Dashboard do Admin ----
app.get('/stats', (req, res) => {
  const concluidas = dados.corridas.filter(x => x.estado === 'concluida');
  const receita = concluidas.reduce((s, x) => s + num(x.preco, 0), 0);
  const comissaoTotal = concluidas.reduce((s, x) => s + num(x.comissao, 0), 0);
  res.json({
    passageiros: dados.passageiros.length,
    motoristas: dados.motoristas.length,
    motoristasOnline: dados.motoristas.filter(x => x.online === true || x.online === 'true').length,
    motoristasPendentes: dados.motoristas.filter(x => x.status === 'Pendente').length,
    corridas: dados.corridas.length,
    pedidosPendentes: dados.corridas.filter(x => x.estado === 'pedido' || x.estado === 'procurar').length,
    corridasDecorrer: dados.corridas.filter(x => ['aceite', 'cheguei', 'decorrer'].includes(x.estado)).length,
    corridasConcluidas: concluidas.length,
    corridasCanceladas: dados.corridas.filter(x => x.estado === 'cancelada').length,
    receita, comissaoTotal, receitaMotoristas: receita - comissaoTotal
  });
});

// ---- Saude do servidor ----
app.get('/', (req, res) => res.json({
  ok: true, app: 'URBANO servidor', versao: 'V2',
  passageiros: dados.passageiros.length, motoristas: dados.motoristas.length, corridas: dados.corridas.length
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('URBANO servidor V2 a correr na porta ' + PORT));
