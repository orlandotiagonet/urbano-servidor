const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Guarda tudo neste ficheiro, para não perder os dados
const FICHEIRO = path.join(__dirname, 'data.json');
let dados = { motoristas: [], passageiros: [], corridas: [] };

if (fs.existsSync(FICHEIRO)) {
  try { dados = JSON.parse(fs.readFileSync(FICHEIRO, 'utf8')); } catch (e) {}
}
if (!dados.motoristas) dados.motoristas = [];
if (!dados.passageiros) dados.passageiros = [];
if (!dados.corridas) dados.corridas = [];

function guardar() {
  fs.writeFileSync(FICHEIRO, JSON.stringify(dados, null, 2));
}

function novoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Cria as rotas: /motoristas, /passageiros, /corridas
['motoristas', 'passageiros', 'corridas'].forEach(tipo => {
  // Ver todos
  app.get('/' + tipo, (req, res) => res.json(dados[tipo]));

  // Criar novo
  app.post('/' + tipo, (req, res) => {
    const item = { ...req.body, id: req.body.id || novoId() };
    dados[tipo].push(item);
    guardar();
    res.status(201).json(item);
  });

  // Editar / aprovar / reprovar
  app.put('/' + tipo + '/:id', (req, res) => {
    const i = dados[tipo].findIndex(x => String(x.id) === String(req.params.id));
    if (i < 0) return res.status(404).json({ erro: 'não encontrado' });
    dados[tipo][i] = { ...dados[tipo][i], ...req.body, id: dados[tipo][i].id };
    guardar();
    res.json(dados[tipo][i]);
  });

  // Apagar
  app.delete('/' + tipo + '/:id', (req, res) => {
    dados[tipo] = dados[tipo].filter(x => String(x.id) !== String(req.params.id));
    guardar();
    res.json({ ok: true });
  });
});

app.get('/', (req, res) => res.send('URBANO servidor a funcionar ✅'));

const PORTA = process.env.PORT || 3000;
app.listen(PORTA, () => console.log('URBANO servidor na porta ' + PORTA));