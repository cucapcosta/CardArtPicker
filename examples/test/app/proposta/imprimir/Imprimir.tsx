"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import type { Arte, Face } from "@/lib/proposta/arte"
import { emFila } from "@/lib/proposta/busca"
import type { LinhaDeck } from "@/lib/proposta/deck"
import { CARTA, dividir, montarFolha, PAPEIS, type Papel } from "@/lib/proposta/folha"
import { abrirDeck } from "@/lib/proposta/guardado"
import { baixarImagem, entregar, prepararCarta } from "@/lib/proposta/imprimir"
import { montarPdf, type ImagemPdf } from "@/lib/proposta/pdf"
import { montarZip, nomeDeArquivo } from "@/lib/proposta/zip"
import { Carta } from "../Carta"

type Peca = { chave: string; arte: Arte; face: Face; nome: string; quantidade: number }
type Saida = "pdf" | "zip-corte" | "zip-sangria"
type Trabalho = { feitas: number; total: number } | null

const ESPACOS = [0, 1, 3] as const
const FOLHAS_NA_TELA = 6
const mb = (bytes: number) => `${(bytes / 1_048_576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`

export function Imprimir() {
  const [linhas, setLinhas] = useState<LinhaDeck[] | null>(null)
  const [papel, setPapel] = useState<Papel>("a4")
  const [espaco, setEspaco] = useState<(typeof ESPACOS)[number]>(0)
  const [cortes, setCortes] = useState(true)
  const [versos, setVersos] = useState(true)
  const [dpi, setDpi] = useState<300 | 600>(300)
  const [trabalho, setTrabalho] = useState<Trabalho>(null)
  const [falhas, setFalhas] = useState<{ saida: Saida; nomes: string[] } | null>(null)
  const [resultado, setResultado] = useState("")
  // O que já foi baixado serve para a próxima tentativa. Só a resolução em uso fica na memória.
  const prontas = useRef<{ dpi: number; imagens: Map<string, ImagemPdf> }>({ dpi: 0, imagens: new Map() })

  useEffect(() => { setLinhas(abrirDeck()) }, [])

  const pecas = useMemo<Peca[]>(() => (linhas ?? []).flatMap((l): Peca[] => {
    if (!l.arte) return []
    const frente: Peca = { chave: `${l.arte.id}|frente`, arte: l.arte, face: "frente", nome: l.nome, quantidade: l.quantidade }
    return l.arte.temVerso && versos ? [frente, { ...frente, chave: `${l.arte.id}|verso`, face: "verso" }] : [frente]
  }), [linhas, versos])
  const folha = useMemo(() => montarFolha(papel, espaco), [papel, espaco])
  const vagas = useMemo(() => pecas.flatMap(p => Array<Peca>(p.quantidade).fill(p)), [pecas])
  const folhas = useMemo(() => dividir(vagas, folha.porFolha), [vagas, folha])
  const semArte = (linhas ?? []).filter(l => !l.arte)
  const temVerso = (linhas ?? []).some(l => l.arte?.temVerso)

  const gerar = async (saida: Saida, mesmoIncompleto = false) => {
    if (trabalho) return
    setFalhas(null)
    setResultado("")
    if (prontas.current.dpi !== dpi) prontas.current = { dpi, imagens: new Map() }
    const { imagens } = prontas.current
    const originais = new Map<string, Blob>()
    const unicas = [...new Map(pecas.map(p => [p.chave, p])).values()]
    const perdidas: string[] = []
    let feitas = 0
    setTrabalho({ feitas, total: unicas.length })
    try {
      await emFila(unicas, 2, async p => {
        try {
          if (saida === "zip-sangria") originais.set(p.chave, await baixarImagem(p.arte, p.face, "folha600"))
          else if (!imagens.has(p.chave)) {
            const crua = await baixarImagem(p.arte, p.face, dpi === 600 ? "folha600" : "folha300")
            imagens.set(p.chave, await prepararCarta(crua, dpi))
          }
        } catch {
          perdidas.push(p.nome)
        }
        setTrabalho({ feitas: ++feitas, total: unicas.length })
      })
      if (perdidas.length > 0 && !mesmoIncompleto) {
        setFalhas({ saida, nomes: [...new Set(perdidas)] })
        return
      }
      if (saida === "pdf") {
        const usadas = new Map(unicas.flatMap(p => { const i = imagens.get(p.chave); return i ? [[p.chave, i] as const] : [] }))
        const paginas = dividir(vagas.filter(p => usadas.has(p.chave)).map(p => p.chave), folha.porFolha)
        const bytes = entregar(montarPdf(folha, paginas, usadas, cortes), "application/pdf", "proxies.pdf")
        setResultado(`PDF pronto: ${paginas.length} ${paginas.length === 1 ? "folha" : "folhas"}, ${mb(bytes)}. Na impressão, deixe a escala em 100%.`)
        return
      }
      const arquivos: Array<{ nome: string; dados: Uint8Array }> = []
      const usados = new Map<string, number>()
      const quantidades = new Map<string, number>()
      for (const p of pecas) quantidades.set(p.chave, (quantidades.get(p.chave) ?? 0) + p.quantidade)
      for (const p of unicas) {
        const crua = originais.get(p.chave)
        const dados = crua ? new Uint8Array(await crua.arrayBuffer()) : imagens.get(p.chave)?.jpeg
        if (!dados) continue
        const base = `${quantidades.get(p.chave)}x-${nomeDeArquivo(p.nome)}${p.face === "verso" ? "-verso" : ""}`
        const vez = (usados.get(base) ?? 0) + 1
        usados.set(base, vez)
        const extensao = crua?.type === "image/png" ? "png" : crua?.type === "image/webp" ? "webp" : "jpg"
        arquivos.push({ nome: `${base}${vez > 1 ? `-${vez}` : ""}.${extensao}`, dados })
      }
      const bytes = entregar(montarZip(arquivos), "application/zip", "proxies.zip")
      setResultado(`ZIP pronto: ${arquivos.length} ${arquivos.length === 1 ? "imagem" : "imagens"}, ${mb(bytes)}. O número no começo do nome é a quantidade de cópias.`)
    } catch (e) {
      setResultado(`Não deu para montar o arquivo: ${(e as Error).message}.`)
    } finally {
      setTrabalho(null)
    }
  }

  if (linhas === null) return <main className="pp-main" />
  if (vagas.length === 0) {
    return (
      <main className="pp-main">
        <h1>Imprimir</h1>
        <p>Ainda não há cartas prontas neste aparelho.</p>
        <Link className="pp-botao forte" href="/proposta/montador">Montar uma lista</Link>
      </main>
    )
  }

  return (
    <main className="pp-main impr">
      <div className="impr-ajustes">
        <h1>Folhas prontas para cortar</h1>
        <p>
          <strong>{vagas.length}</strong> {vagas.length === 1 ? "carta" : "cartas"} de {CARTA.largura}&nbsp;×&nbsp;{CARTA.altura}&nbsp;mm
          em <strong>{folhas.length}</strong> {folhas.length === 1 ? "folha" : "folhas"}.
        </p>
        {semArte.length > 0 && (
          <p className="pp-aviso atencao">
            Sem arte, fora das folhas: {semArte.map(l => l.nome).join(", ")}. <Link className="pp-link" href="/proposta/montador">Resolver no montador</Link>
          </p>
        )}

        <fieldset className="pp-escolha">
          <legend>Papel</legend>
          {(Object.keys(PAPEIS) as Papel[]).map(p => (
            <label key={p}><input type="radio" name="papel" checked={papel === p} onChange={() => setPapel(p)} /><span>{PAPEIS[p].nome}</span></label>
          ))}
        </fieldset>
        <fieldset className="pp-escolha">
          <legend>Espaço entre as cartas</legend>
          {ESPACOS.map(e => (
            <label key={e}><input type="radio" name="espaco" checked={espaco === e} onChange={() => setEspaco(e)} /><span>{e === 0 ? "Nenhum" : `${e} mm`}</span></label>
          ))}
        </fieldset>
        <fieldset className="pp-escolha">
          <legend>Qualidade</legend>
          <label><input type="radio" name="dpi" checked={dpi === 300} onChange={() => setDpi(300)} /><span>300 dpi</span></label>
          <label><input type="radio" name="dpi" checked={dpi === 600} onChange={() => setDpi(600)} /><span>600 dpi, mais pesado</span></label>
        </fieldset>
        <label className="pp-marcar"><input type="checkbox" checked={cortes} onChange={e => setCortes(e.target.checked)} /> Linhas de corte</label>
        {temVerso && (
          <label className="pp-marcar"><input type="checkbox" checked={versos} onChange={e => setVersos(e.target.checked)} /> Incluir o verso das cartas de duas faces</label>
        )}

        <div className="pp-acoes">
          <button type="button" className="pp-botao forte" disabled={trabalho !== null} onClick={() => void gerar("pdf")}>Baixar PDF</button>
          <button type="button" className="pp-botao" disabled={trabalho !== null} onClick={() => void gerar("zip-corte")}>ZIP com as cartas cortadas</button>
          <button type="button" className="pp-botao" disabled={trabalho !== null} onClick={() => void gerar("zip-sangria")}>ZIP com sangria, para gráfica</button>
        </div>
        <div aria-live="polite">
          {trabalho && (
            <p className="impr-progresso">
              <progress max={trabalho.total} value={trabalho.feitas} aria-label="Imagens prontas" />
              {trabalho.feitas} de {trabalho.total} imagens
            </p>
          )}
          {falhas && (
            <p className="pp-aviso atencao">
              Estas imagens não carregaram: {falhas.nomes.join(", ")}.{" "}
              <button type="button" className="pp-link" onClick={() => void gerar(falhas.saida)}>Tentar de novo</button>{" "}
              <button type="button" className="pp-link" onClick={() => void gerar(falhas.saida, true)}>Baixar sem elas</button>
            </p>
          )}
          {resultado && <p className="pp-aviso">{resultado}</p>}
        </div>
        <p className="pp-fraco">O arquivo é montado neste aparelho. As artes de fã vêm com sangria, e o corte já sai certo no PDF.</p>
      </div>

      <div className="impr-folhas">
        {folhas.slice(0, FOLHAS_NA_TELA).map((cartas, i) => (
          <figure key={i}>
            <div className="impr-folha" style={{ aspectRatio: `${folha.largura} / ${folha.altura}` }}>
              {cortes && (
                <svg viewBox={`0 0 ${folha.largura} ${folha.altura}`} aria-hidden="true">
                  {folha.marcas.map((m, k) => <line key={k} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />)}
                </svg>
              )}
              {cartas.map((p, v) => {
                const pos = folha.posicoes[v]!
                const lugar: CSSProperties = {
                  left: `${(pos.x / folha.largura) * 100}%`,
                  top: `${(pos.y / folha.altura) * 100}%`,
                  width: `${(CARTA.largura / folha.largura) * 100}%`,
                  height: `${(CARTA.altura / folha.altura) * 100}%`,
                }
                return <div key={v} className="impr-vaga" style={lugar}><Carta arte={p.arte} face={p.face} tamanho="miniatura" alt={p.nome} /></div>
              })}
            </div>
            <figcaption>Folha {i + 1} de {folhas.length}</figcaption>
          </figure>
        ))}
        {folhas.length > FOLHAS_NA_TELA && <p className="pp-fraco">Mais {folhas.length - FOLHAS_NA_TELA} no arquivo.</p>}
      </div>
    </main>
  )
}
