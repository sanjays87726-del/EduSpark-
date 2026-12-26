import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const apiUrl = new URL("../src/lib/eduspark/api.ts", import.meta.url);
const dbUrl = new URL("../src/lib/db.ts", import.meta.url);

test("EduSpark SQL API rejects unsafe and dynamically-built SQL", async () => {
  const source = await readFile(apiUrl, "utf8");
  const ast = ts.createSourceFile("api.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const problems = [];
  let queryCount = 0;

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (ts.isPropertyAccessExpression(expression)) {
        const method = expression.name.text;
        if (method === "unsafe" || method === "raw") {
          problems.push(`unsafe SQL helper at offset ${node.getStart(ast)}`);
        }
        if (method === "query" && ts.isIdentifier(expression.expression) && expression.expression.text === "sql") {
          queryCount += 1;
          const statement = node.arguments[0];
          const params = node.arguments[1];
          if (!statement || !(ts.isStringLiteral(statement) || ts.isNoSubstitutionTemplateLiteral(statement))) {
            problems.push(`sql.query must use a static SQL statement at offset ${node.getStart(ast)}`);
          }
          if (!params || !ts.isArrayLiteralExpression(params)) {
            problems.push(`sql.query must pass an explicit parameter array at offset ${node.getStart(ast)}`);
          } else if (statement && (ts.isStringLiteral(statement) || ts.isNoSubstitutionTemplateLiteral(statement))) {
            const placeholders = [...statement.text.matchAll(/\\$(\\d+)/g)].map((m) => Number(m[1]));
            const max = placeholders.length ? Math.max(...placeholders) : 0;
            if (max !== params.elements.length) {
              problems.push(`SQL placeholder count (${max}) does not match bound values (${params.elements.length}) at offset ${node.getStart(ast)}`);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(queryCount > 0, "expected to audit SQL query call sites");
  assert.deepEqual(problems, []);
});

test("database adapter always sends values separately from SQL text", async () => {
  const source = await readFile(dbUrl, "utf8");
  assert.match(source, /pool\\.query\\(text, params\\)/, "Neon must use node-postgres parameter binding");
  assert.match(source, /pg\\.query<T>\\(text, params\\)/, "PGlite must use parameter binding");
  assert.match(source, /text \\+= `\\$\\$\\{i \\+ 1\\}\\$\\{strings\\[i \\+ 1\\]\\}`/, "tagged SQL values must become positional parameters");
  assert.match(source, /params: unknown\\[\\]/, "raw query API must require an explicit parameter array");
});
