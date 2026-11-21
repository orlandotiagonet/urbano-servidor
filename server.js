const express = require('express');
const cors = require('cors');
const fs = require('fs');
const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

const FICHEIRO = './dados.json';

// Carregar dados guardados no ficheiro (se existir)
let dados = { passageiros: [], motoristas: [], corridas: [] };
try {
  if (fs.existsSync(FICHEIRO)) {
    dados = JSON.parse(fs.readFileSync(FICHEIRO, 'utf8'));
    if (!dados.passageiros) dados.passageiros = [];
    if (!dados.motoristas) dados.motoristas = [];
    if (!dados.corridas) dados.corridas = [];
    console.log('Dados carregados do ficheiro:', dados.passageiros.length, 'passageiros,', dados.motoristas.length, 'motoristas');
  }
} catch (e) { console.log('Sem ficheiro antigo, a comecar vazio'); }

function guardar() {
  try { fs.writeFileSync(FICHEIRO, JSON.stringify(dados)); } catch (e) { console.log('Erro a guardar:', e.message); }
}

app.get('/', (req, res) => res.send('URBANO servidor a funcionar ✅'));

function rotas(nome) {
  app.get('/' + nome, (req, res) => res.json(dados[nome]));
  app.post('/' + nome, (req, res) => {
    const novo = { ...req.body, id: Date.now().toString() + Math.floor(Math.random() * 1000) };
    dados[nome].push(novo);
    guardar();
    res.json(novo);
  });
  app.put('/' + nome + '/:id', (req, res) => {
    const i = dados[nome].findIndex(x => String(x.id) === String(req.params.id));
    if (i === -1) return res.status(404).json({ erro: 'nao encontrado' });
    dados[nome][i] = { ...dados[nome][i], ...req.body };
    guardar();
    res.json(dados[nome][i]);
  });
  app.delete('/' + nome + '/:id', (req, res) => {
    dados[nome] = dados[nome].filter(x => String(x.id) !== String(req.params.id));
    guardar();
    res.json({ ok: true });
  });
}
rotas('passageiros');
rotas('motoristas');
rotas('corridas');

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('URBANO servidor na porta ' + PORT));
