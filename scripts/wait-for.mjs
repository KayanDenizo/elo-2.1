// Espera uma URL responder (usado pelo `npm run dev` antes de abrir o Electron).
const url = process.argv[2];
const deadline = Date.now() + 60_000;
while (Date.now() < deadline) {
  try {
    const res = await fetch(url);
    if (res.ok || res.status < 500) process.exit(0);
  } catch {}
  await new Promise((r) => setTimeout(r, 300));
}
console.error(`[wait-for] ${url} não respondeu em 60s`);
process.exit(1);
