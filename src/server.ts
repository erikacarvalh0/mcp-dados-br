import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import catalogo_json from "./catalogo_series.json" with { type: "json" };

export function createServer(): McpServer {
  const catalogo_series: Record<string, number> = catalogo_json;

  const lista_series = Object.entries(catalogo_series)
    .map(([nome, cod]) => `${nome} (${cod})`)
    .join(", ");

  z.config(z.locales.pt());

  const dataBR = z
    .string()
    .regex(/^\d{2}\/\d{2}\/\d{4}$/, "Use o formato dd/mm/aaaa, ex.: 01/01/2025.");

  const codigoPositivo = (campo: string) =>
    z.number().int(`${campo} deve ser um número inteiro.`).positive(`${campo} deve ser positivo.`);

  function paraData(texto: string): Date {
    const [dia, mes, ano] = texto.split("/").map(Number);
    return new Date(Date.UTC(ano, mes - 1, dia));
  }

  function paraTexto(d: Date): string {
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${d.getUTCFullYear()}`;
  }

  function janelasDe10Anos(inicio: Date, fim: Date): [Date, Date][] {
    const janelas: [Date, Date][] = [];
    let atual = inicio;
    while (atual <= fim) {
      const limite = new Date(Date.UTC(
        atual.getUTCFullYear() + 10, atual.getUTCMonth(), atual.getUTCDate() - 1
      ));
      const fimJanela = limite < fim ? limite : fim;
      janelas.push([atual, fimJanela]);
      atual = new Date(fimJanela.getTime() + 24 * 60 * 60 * 1000); // dia seguinte
    }
    return janelas;
  }

  type Estado = { id: number; sigla: string; nome: string };
  
  let estadosCache: Estado[] | null = null;

  async function listarEstados(): Promise<Estado[]> {
    if (!estadosCache) {
      const res = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/estados?orderBy=nome");
      if (!res.ok) throw new Error(`O IBGE recusou a lista de estados (HTTP ${res.status}).`);
      estadosCache = await res.json();
    }
    return estadosCache!;
  }

  const server = new McpServer({ name: "dados-br", version: "0.1.0" });

  server.registerTool(
    "listar_municipios",
    {
      description: "Lista os municípios de um estado brasileiro. Recebe a sigla da UF, ex.: PE, SP.",
      inputSchema: { uf: z.string().regex(/^[A-Za-z]{2}$/, "Informe a sigla da UF com 2 letras, ex.: PE.") },
    },
    async ({ uf }) => {
      const estados = await listarEstados();
      const sigla = uf.toUpperCase();
      const estado = estados.find((e) => e.sigla === sigla);

      if (!estado) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: `UF "${sigla}" não existe. Siglas válidas: ${estados.map((e) => e.sigla).join(", ")}.`,
          }],
        };
      }

      const res = await fetch(
        `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf.toUpperCase()}/municipios`
      );
      const municipios = await res.json();
      
      if(!Array.isArray(municipios) || municipios.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: `Nenhum município encontrado para ${estado.nome}.` }],
        };
      }
      
      const nomes = municipios.map((m: any) => `${m.nome} (id: ${m.id})`).join("\n");
      return {
        content: [{ type: "text", text: `${municipios.length} municípios em ${estado.nome}:\n${nomes}` }],
      };
    }
  );

  server.registerTool(
    "consultar_agregado_ibge",
    {
      description: "Consulta dados do IBGE (SIDRA) para um município. Ex.: população estimada = agregado 6579, variável 9324, período -1 (mais recente). Precisa do código IBGE do município (7 dígitos); se não souber, chame antes listar_municipios.",
    inputSchema: {
      agregado: codigoPositivo("O código do agregado"),
      variavel: codigoPositivo("O código da variável"),
      id_municipio:  z.number().int().min(1000000, "O código IBGE do município tem 7 dígitos.").max(9999999, "O código IBGE do município tem 7 dígitos."),
      periodo: z.string().min(1, "Informe o período, ex.: 2024 ou -1 para o mais recente."),
    },
    },
    async ({ agregado, periodo, variavel, id_municipio }) => {
      const res = await fetch(
        `https://servicodados.ibge.gov.br/api/v3/agregados/${agregado}/periodos/${periodo}/variaveis/${variavel}?localidades=N6[${id_municipio}]`
      );

      if (!res.ok) {
        return { 
          isError: true,
          content: [{ type: "text", text: `O IBGE recusou a consulta (HTTP ${res.status}). Confira os códigos de agregado, variável e período.` }]
        };
      }

      const agregados = await res.json();
    
      if (!Array.isArray(agregados) || agregados.length === 0) {
        return { 
          isError: true,
          content: [{ type: "text", text: "O IBGE não retornou dados para essa combinação." }]
        };
      }

      const linhas: string[] = agregados.flatMap((a: any) =>
        a.resultados.flatMap((r: any) => r.series.map((s: any) =>
          `${a.variavel} (${s.localidade.nome}): ` +
          Object.entries(s.serie).map(([ano, val]) => `${ano}: ${val} ${a.unidade}`).join(", ")
        ))
      );

      return {
        content: [{ type: "text", text: `${linhas.length} resultado(s):\n${linhas.join("\n")}` }],
      };
    }
  );

  server.registerTool(
    "buscar_serie_bcb",
    {
      description:  `Busca qualquer série do SGS do Banco Central, por nome do catálogo ou código numérico. Séries conhecidas: ${lista_series}. Sem datas, retorna o valor mais recente; com data_inicial e data_final (dd/mm/aaaa), retorna o período (períodos longos são divididos automaticamente).`,
      inputSchema: {
        serie: z.string().min(1, "Informe o nome ou o código da série."),
        data_inicial: dataBR.optional(),
        data_final: dataBR.optional(),
      },
    },
    async ({ serie, data_inicial, data_final }) => {

      if (Boolean(data_inicial) !== Boolean(data_final)) {
        return { 
          isError: true, 
          content: [{ type: "text", text: "Informe data_inicial e data_final juntas, ou nenhuma das duas para o valor mais recente." }] 
        };
      }

      if (data_inicial && data_final) {
        for (const d of [data_inicial, data_final]) {
          if (paraTexto(paraData(d)) !== d) {
            return { 
              isError: true, 
              content: [{ type: "text", text: `A data ${d} não existe.` }] 
            };
          }
        }
        if (paraData(data_inicial) > paraData(data_final)) {
          return { 
            isError: true, 
            content: [{ type: "text", text: "data_inicial deve ser anterior a data_final." }] 
          };
        }
      }

      let codigo: string;
      if (Object.hasOwn(catalogo_series, serie)) {
        codigo = String(catalogo_series[serie]);
      } else if (/^\d+$/.test(serie.trim())) {
        codigo = serie.trim();
      } else {
        return {
          isError: true,
          content: [{
            type: "text",
            text: `Série "${serie}" não encontrada. Use um código numérico do SGS ou um destes nomes: ${Object.keys(catalogo_series).join(", ")}`,
          }],
        };
      }

      const urlBase = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${codigo}/dados`;
      const urls = data_inicial && data_final
        ? janelasDe10Anos(paraData(data_inicial), paraData(data_final)).map(([i, f]) =>
            `${urlBase}?formato=json&dataInicial=${paraTexto(i)}&dataFinal=${paraTexto(f)}`)
        : [`${urlBase}/ultimos/1?formato=json`];

      let series: { data: string; valor: string }[] = [];

      for (const url of urls) {
        const res = await fetch(url);
        
        if (res.status === 404) continue; // o BC usa 404 para "sem dados nesse período"
        
        if (!res.ok) {
          return { isError: true, content: [{ type: "text", text: `O BC recusou a consulta da série ${codigo} (HTTP ${res.status}).` }] };
        }
        const texto = await res.text();
        try {
          const parte = JSON.parse(texto);
          if (Array.isArray(parte)) series.push(...parte);
        } catch {
          return { 
            isError: true, 
            content: [{ type: "text", text: `Resposta inesperada do BC para a série ${codigo}: ${texto.slice(0, 200)}` }] 
          };
        }
      }

      if (!Array.isArray(series) || series.length === 0) {
        return {
          content: [{ type: "text", text: `A série ${codigo} não tem dados para o período pedido.` }],
        };
      }
      
      const valores = series.map((s: any) => `${s.valor} em ${s.data}`).join("\n");
      const periodo = data_inicial && data_final ? `de ${data_inicial} a ${data_final}` : "hoje";

      return {
        isError: false,
        content: [{ type: "text", text: `${series.length} para ${periodo}: ${valores}` }],
      };
    }
  );

  return server;
}