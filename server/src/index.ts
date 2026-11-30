// Servidor do Elo:  npm run server   (Node 22.18+ roda .ts direto)
import { config } from './config.ts';
import { createEloServer } from './app.ts';

const { server, hasWeb } = createEloServer();
server.listen(config.port, config.host, () => {
  const turn = config.turn.urls.length ? 'TURN configurado' : 'sem TURN (defina TURN_URLS / TURN_USERNAME / TURN_CREDENTIAL)';
  console.log(`
  Sintonia · servidor no ar em http://localhost:${config.port}`);
  console.log(`  dados: ${config.dataDir}`);
  console.log(`  web:   ${hasWeb ? 'servindo web-dist/' : 'não buildada (npm run build:web)'}`);
  console.log(`  rede:  ${turn}
`);
});

const shutdown = () => {
  server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
