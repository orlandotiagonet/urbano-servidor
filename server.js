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
let dados = { passageiros: [], motoristas: [], corridas: [] };
try {
  if (fs.existsSync(ARQ)) {
    const lido = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
    dados.passageiros = Array.isArray(lido.passageiros) ? lido.passageiros : [];
    dados.motoristas = Array.isArray(lido.motoristas) ? lido.motoristas : [];
    dados.corridas = Array.isArray(lido.corridas) ? lido.corridas : [];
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
function criar(tipo, corpo) {
  const item = { ...corpo };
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
  app.post('/' + tipo, (req, res) => {
    const corpo = req.body || {};
    // Cadastro NOVO: numero ja registado nao pode cadastrar outra vez
    if (corpo.novoCadastro) {
      const t = tel(corpo.telefone);
      if (t && (dados[tipo] || []).some(x => tel(x.telefone) === t)) return res.status(409).json({ erro: 'Telefone já cadastrado' });
    }
    res.json(criar(tipo, corpo));
  });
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
