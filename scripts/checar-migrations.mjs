// Barra mudanças no banco que apagam dados já salvos (tabela, coluna, linhas) antes de chegarem à produção.
// Uma migration destrutiva só passa com a linha "-- destrutiva-aprovada: <motivo>" no arquivo, depois de revisada.
// Uso: node scripts/checar-migrations.mjs   (roda no GitHub a cada PR)
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const pasta = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "prisma", "migrations");
const PERIGOSOS = [
  [/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?/gi, "apaga uma tabela"],
  [/\bDROP\s+COLUMN\b/gi, "apaga uma coluna"],
  [/\bTRUNCATE\b/gi, "esvazia uma tabela"],
  [/\bDELETE\s+FROM\b/gi, "apaga linhas"],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(?:SET\s+DATA\s+)?TYPE\b/gi, "muda o tipo de uma coluna"],
  [/\bDROP\s+SCHEMA\b/gi, "apaga um schema"],
];

let falhas = 0;
for (const dir of readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const sql = readFileSync(path.join(pasta, dir, "migration.sql"), "utf8");
  if (/^--\s*destrutiva-aprovada:/m.test(sql)) continue;
  const semComentarios = sql.replace(/--.*$/gm, "");
  for (const [re, oQue] of PERIGOSOS) {
    for (const m of semComentarios.matchAll(re)) {
      // tabela auxiliar criada e apagada na mesma migration não tem dado de ninguém
      if (m[1] && new RegExp(`CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?TABLE\\s+"?${m[1]}"?\\b`, "i").test(semComentarios)) continue;
      console.error(`✗ ${dir}: "${m[0].trim()}" ${oQue}.`);
      falhas++;
    }
  }
}
if (falhas) {
  console.error(`\n${falhas} comando(s) que apagam dados salvos. Revise e, se for intencional, acrescente "-- destrutiva-aprovada: <motivo>" na migration.`);
  process.exit(1);
}
console.log("Migrations conferidas: nenhuma apaga dados salvos.");
