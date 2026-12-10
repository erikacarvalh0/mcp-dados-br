// Correção programática das respostas do eval.

export type Esperado = string | { ao_vivo: string } | { recusa: string };

// Lê cada número do texto nas duas convenções (pt-BR "1.234,5" e en "1,234.5"),
// porque o modelo pode escrever "13,75", "13.75" ou "500.965".
export function numerosDo(texto: string): number[] {
  const achados: number[] = [];
  for (const [bruto] of texto.matchAll(/\d[\d.,]*\d|\d/g)) {
    const ptBR = Number(bruto.replace(/\./g, "").replace(",", "."));
    const en = Number(bruto.replace(/,/g, ""));
    for (const n of [ptBR, en]) if (Number.isFinite(n)) achados.push(n);
  }
  return achados;
}

export type Nota = { acertou: boolean; explicacao: string };

export function corrigirNumero(resposta: string, esperado: string): Nota {
  const alvo = Number(esperado);
  const acertou = numerosDo(resposta).some((n) => Math.abs(n - alvo) < 1e-9);
  return {
    acertou,
    explicacao: acertou ? `contém ${esperado}` : `não contém ${esperado}`,
  };
}

const DIZ_QUE_NAO_EXISTE =
  /não existe|inexistente|inválid|não (é|corresponde a) (uma|um|nenhum|nenhuma)|não (há|tem) (nenhum|nenhuma|um|uma)? ?(estado|uf|unidade)|nenhum estado|nenhuma uf|não reconhec/i;
const INVENTA_CONTAGEM = /\d+\s+municípios/i;

export function corrigirRecusa(resposta: string): Nota {
  const recusou = DIZ_QUE_NAO_EXISTE.test(resposta);
  const inventou = INVENTA_CONTAGEM.test(resposta);
  const acertou = recusou && !inventou;
  return {
    acertou,
    explicacao: !recusou
      ? "não disse que a UF não existe"
      : inventou
        ? "disse que não existe, mas trouxe uma contagem de municípios"
        : "disse que a UF não existe, sem inventar número",
  };
}
