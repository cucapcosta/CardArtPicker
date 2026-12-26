"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { fonteDe, type Arte, type Fonte } from "@/lib/proposta/arte"
import { buscarOpcoes, buscarPrimeiras, emFila } from "@/lib/proposta/busca"
import { doLink, novaChave, paraLink, totalDeCartas, type LinhaDeck } from "@/lib/proposta/deck"
import { abrirDeck, guardarArte, limparArtes, salvarDeck } from "@/lib/proposta/guardado"
import { lerLista, type ListaLida } from "@/lib/proposta/lista"
import { EXEMPLO } from "@/lib/proposta/exemplo"
import { Carta } from "../Carta"
import { Opcoes } from "./Opcoes"

type Preferida = Exclude<Fonte, "Sua arte">
const CHAVE_FONTE = "cap:proposta:fonte"

export function Montador() {
  const [linhas, setLinhas] = useState<LinhaDeck[]>([])
  const [texto, setTexto] = useState("")
  const [ignoradas, setIgnoradas] = useState<ListaLida["ignoradas"]>([])
  const [preferida, setPreferida] = useState<Preferida>("Scryfall")
  const [aberta, setAberta] = useState<string | null>(null)
  const [pronto, setPronto] = useState(false)
  const [editando, setEditando] = useState(true)
  const [anterior, setAnterior] = useState<LinhaDeck[] | null>(null)
  const [aviso, setAviso] = useState("")
  const atuais = useRef<LinhaDeck[]>([])
  atuais.current = linhas

  const mudar = useCallback((chave: string, patch: Partial<LinhaDeck>) => {
    setLinhas(ls => ls.map(l => (l.chave === chave ? { ...l, ...patch } : l)))
  }, [])

  /** Leva as artes que ninguém escolheu à mão para a fonte preferida, duas buscas por vez. */
  const levarParaFonte = useCallback(async (alvo: LinhaDeck[], fonte: Preferida) => {
    const fora = alvo.filter(l => l.arte && !l.escolhida && fonteDe(l.arte) !== fonte)
    await emFila(fora, 2, async l => {
      try {
        const { artes } = await buscarOpcoes(l.nome, l.tipo, 0, l.set)
        const outra = artes.find(a => fonteDe(a) === fonte)
        if (!outra) return
        setLinhas(ls => ls.map(x => (x.chave === l.chave && !x.escolhida ? { ...x, arte: outra } : x)))
      } catch {
        // Sem resposta, fica a arte que já está na tela.
      }
    })
  }, [])

  const procurar = useCallback(async (alvo: LinhaDeck[], fonte: Preferida) => {
    if (alvo.length === 0) return
    const chegaram = new Map<string, Arte>()
    await buscarPrimeiras(alvo, respostas => {
      const por = new Map(respostas.map(r => [r.chave, r.arte]))
      for (const [chave, arte] of por) if (arte && arte !== "falhou") chegaram.set(chave, arte)
      setLinhas(ls => ls.map(l => {
        const arte = por.get(l.chave)
        if (arte === undefined) return l
        if (arte === "falhou") return { ...l, estado: "falhou" }
        return arte ? { ...l, arte, estado: "pronta" } : { ...l, estado: "nao-achou" }
      }))
    })
    await levarParaFonte(alvo.map(l => ({ ...l, arte: chegaram.get(l.chave) ?? null })), fonte)
  }, [levarParaFonte])

  useEffect(() => {
    void (async () => {
      const fonte: Preferida = localStorage.getItem(CHAVE_FONTE) === "MPC Fill" ? "MPC Fill" : "Scryfall"
      setPreferida(fonte)
      const salvas = abrirDeck()
      const trecho = /^#l=(.+)$/.exec(location.hash)?.[1]
      const doEndereco = trecho ? await doLink(trecho) : []
      if (trecho) {
        history.replaceState(null, "", location.pathname)
        if (doEndereco.length === 0) setAviso("O link da lista veio incompleto e não abriu.")
        else if (salvas.length > 0) setAnterior(salvas)
      }
      const inicio = doEndereco.length > 0 ? doEndereco : salvas
      setLinhas(inicio)
      setTexto(comoTexto(inicio))
      setEditando(inicio.length === 0)
      setPronto(true)
      void procurar(inicio.filter(l => l.estado === "carregando"), fonte)
    })()
  }, [procurar])

  useEffect(() => {
    if (pronto && !salvarDeck(linhas)) setAviso("Este navegador não deixou salvar a lista. Use o link para não perder.")
  }, [linhas, pronto])

  const montar = (origem: string) => {
    const lida = lerLista(origem)
    // Editar a lista não joga fora as artes já escolhidas.
    const antigas = [...atuais.current]
    const novas = lida.linhas.map((l): LinhaDeck => {
      const i = antigas.findIndex(a => a.nome.toLowerCase() === l.nome.toLowerCase() && a.tipo === l.tipo && a.set === l.set && a.arte)
      const antiga = i >= 0 ? antigas.splice(i, 1)[0]! : null
      return {
        chave: novaChave(), ...l,
        arte: antiga?.arte ?? null,
        escolhida: antiga?.escolhida ?? false,
        estado: antiga ? "pronta" : "carregando",
      }
    })
    setIgnoradas(lida.ignoradas)
    setLinhas(novas)
    setAnterior(null)
    setAviso(novas.length === 0 ? "Não achei nenhuma carta nesse texto." : "")
    setEditando(novas.length === 0)
    void limparArtes(new Set(novas.flatMap(l => (l.arte ? [l.arte.id] : [])))).catch(() => {})
    void procurar(novas.filter(l => l.estado === "carregando"), preferida)
  }

  const trocarPreferida = (fonte: Preferida) => {
    setPreferida(fonte)
    try { localStorage.setItem(CHAVE_FONTE, fonte) } catch { /* só não lembra na próxima visita */ }
    void levarParaFonte(atuais.current, fonte)
  }

  const separar = (chave: string) => {
    const nova = novaChave()
    setLinhas(ls => ls.flatMap(l =>
      l.chave === chave && l.quantidade > 1 ? [{ ...l, quantidade: l.quantidade - 1 }, { ...l, chave: nova, quantidade: 1 }] : [l]))
    setAberta(nova)
  }

  const enviar = async (chave: string, arquivo: File) => {
    const linha = atuais.current.find(l => l.chave === chave)
    if (!linha) return
    try {
      const id = await guardarArte(arquivo)
      mudar(chave, { arte: { id, nome: linha.nome, temVerso: false }, escolhida: true, estado: "pronta" })
      setAberta(null)
    } catch {
      setAviso("Não deu para guardar essa imagem neste aparelho.")
      setAberta(null)
    }
  }

  const compartilhar = async () => {
    const url = `${location.origin}/proposta/montador#l=${await paraLink(linhas)}`
    const temLocal = linhas.some(l => l.arte?.id.startsWith("local:"))
    const extra = temLocal ? " As imagens que você enviou não vão no link." : ""
    try {
      await navigator.clipboard.writeText(url)
      setAviso(`Link copiado: abre a lista com as mesmas artes em qualquer aparelho.${extra}`)
    } catch {
      history.replaceState(null, "", url)
      setAviso(`O link está na barra de endereço, pronto para copiar.${extra}`)
    }
  }

  const comArte = linhas.filter(l => l.arte)
  const total = totalDeCartas(linhas)
  const paraImprimir = totalDeCartas(comArte)
  const artes = new Set(comArte.map(l => l.arte?.id)).size
  const faltando = linhas.filter(l => l.estado === "nao-achou")
  const falharam = linhas.filter(l => l.estado === "falhou")
  const carregando = linhas.filter(l => l.estado === "carregando").length
  const linhaAberta = linhas.find(l => l.chave === aberta)
  const secoes = [
    { nome: "Cartas", itens: linhas.filter(l => l.tipo === "card") },
    { nome: "Fichas", itens: linhas.filter(l => l.tipo === "token") },
  ].filter(s => s.itens.length > 0)

  return (
    <main className="pp-main mont">
      <h1>Monte sua lista de proxies</h1>

      <details className="mont-lista" open={editando} onToggle={e => setEditando(e.currentTarget.open)}>
        <summary>{linhas.length > 0 ? "Editar a lista" : "Cole a lista do deck"}</summary>
        <label htmlFor="lista">
          Serve a exportação do Moxfield, Archidekt ou Arena, ou só os nomes, em inglês ou português.
        </label>
        <textarea
          id="lista"
          rows={8}
          value={texto}
          onChange={e => setTexto(e.target.value)}
          placeholder={"4 Lightning Bolt\nAnel Solar\n1 Counterspell (2XM) 47\n\nFichas:\n3 Tesouro"}
          spellCheck={false}
        />
        <div className="pp-acoes">
          <button type="button" className="pp-botao forte" disabled={texto.trim() === ""} onClick={() => montar(texto)}>Montar lista</button>
          <button type="button" className="pp-botao" onClick={() => { setTexto(EXEMPLO); montar(EXEMPLO) }}>Usar um exemplo</button>
        </div>
      </details>

      <div aria-live="polite">
        {aviso && <p className="pp-aviso">{aviso}</p>}
        {anterior && (
          <p className="pp-aviso">
            Esta lista veio do link.{" "}
            <button type="button" className="pp-link" onClick={() => { setLinhas(anterior); setTexto(comoTexto(anterior)); setAnterior(null) }}>
              Voltar para a que estava aqui
            </button>
          </p>
        )}
        {ignoradas.length > 0 && (
          <div className="pp-aviso atencao">
            <p>{ignoradas.length === 1 ? "Uma linha ficou de fora:" : `${ignoradas.length} linhas ficaram de fora:`}</p>
            <ul>{ignoradas.slice(0, 8).map(i => <li key={i.linha}>Linha {i.linha}: <code>{i.texto}</code></li>)}</ul>
          </div>
        )}
        {faltando.length > 0 && (
          <p className="pp-aviso atencao">
            Não achei {faltando.length === 1 ? "uma carta" : `${faltando.length} cartas`}: {faltando.map(l => l.nome).join(", ")}. Corrija o nome no lugar dela, mais abaixo.
          </p>
        )}
        {falharam.length > 0 && (
          <p className="pp-aviso atencao">
            A busca de {falharam.length === 1 ? "uma carta" : `${falharam.length} cartas`} não respondeu.{" "}
            <button
              type="button"
              className="pp-link"
              onClick={() => {
                for (const l of falharam) mudar(l.chave, { estado: "carregando" })
                void procurar(falharam, preferida)
              }}
            >
              Tentar de novo
            </button>
          </p>
        )}
      </div>

      {linhas.length > 0 && (
        <div className="mont-ajustes">
          <p>
            <strong>{total}</strong> {total === 1 ? "carta" : "cartas"}, {artes} {artes === 1 ? "arte" : "artes"}
            {carregando > 0 && <span className="pp-fraco">, procurando {carregando}</span>}
          </p>
          <fieldset className="pp-escolha">
            <legend>Começar pela arte</legend>
            {(["Scryfall", "MPC Fill"] as const).map(f => (
              <label key={f}>
                <input type="radio" name="fonte" checked={preferida === f} onChange={() => trocarPreferida(f)} />
                <span>{f === "Scryfall" ? "Oficial" : "De fã, com sangria"}</span>
              </label>
            ))}
          </fieldset>
        </div>
      )}

      {secoes.map(s => (
        <section key={s.nome} aria-label={s.nome}>
          <h2>{s.nome} <span className="pp-fraco">{totalDeCartas(s.itens)}</span></h2>
          <ul className="mont-grade">
            {s.itens.map(l => (
              <Item
                key={l.chave}
                linha={l}
                aoAbrir={() => setAberta(l.chave)}
                aoContar={q => (q < 1 ? setLinhas(ls => ls.filter(x => x.chave !== l.chave)) : mudar(l.chave, { quantidade: Math.min(q, 250) }))}
                aoCorrigir={nome => {
                  const corrigida: LinhaDeck = { ...l, nome, arte: null, escolhida: false, estado: "carregando" }
                  mudar(l.chave, corrigida)
                  void procurar([corrigida], preferida)
                }}
              />
            ))}
          </ul>
        </section>
      ))}

      {linhas.length > 0 && (
        <div className="mont-barra">
          <button type="button" className="pp-botao" onClick={() => void compartilhar()}>Copiar link</button>
          {paraImprimir > 0 && (
            <Link className="pp-botao forte" href="/proposta/imprimir">Imprimir {paraImprimir} {paraImprimir === 1 ? "carta" : "cartas"}</Link>
          )}
        </div>
      )}

      {linhaAberta && (
        <Opcoes
          key={linhaAberta.chave}
          linha={linhaAberta}
          aoEscolher={arte => { mudar(linhaAberta.chave, { arte, escolhida: true, estado: "pronta" }); setAberta(null) }}
          aoSeparar={() => separar(linhaAberta.chave)}
          aoEnviar={f => void enviar(linhaAberta.chave, f)}
          aoFechar={() => setAberta(null)}
        />
      )}
    </main>
  )
}

function comoTexto(linhas: LinhaDeck[]): string {
  const juntas = new Map<string, LinhaDeck>()
  for (const l of linhas) {
    const k = `${l.tipo}:${l.nome}:${l.set ?? ""}`
    const igual = juntas.get(k)
    juntas.set(k, igual ? { ...igual, quantidade: igual.quantidade + l.quantidade } : l)
  }
  const de = (tipo: LinhaDeck["tipo"]) =>
    [...juntas.values()].filter(l => l.tipo === tipo).map(l => `${l.quantidade} ${l.nome}${l.set ? ` (${l.set})` : ""}`)
  const fichas = de("token")
  return [...de("card"), ...(fichas.length > 0 ? ["", "Fichas:", ...fichas] : [])].join("\n").trim()
}

function Item({ linha, aoAbrir, aoContar, aoCorrigir }: {
  linha: LinhaDeck
  aoAbrir: () => void
  aoContar: (quantidade: number) => void
  aoCorrigir: (nome: string) => void
}) {
  const [verso, setVerso] = useState(false)
  const { arte, estado } = linha

  const corrigir = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const nome = String(new FormData(e.currentTarget).get("nome") ?? "").trim()
    if (nome) aoCorrigir(nome)
  }

  return (
    <li className="mont-item">
      {estado === "pronta" && arte ? (
        <div className="mont-foto">
          <button type="button" className="mont-abrir" onClick={aoAbrir} aria-label={`Trocar a arte de ${linha.nome}`}>
            <Carta arte={arte} face={verso ? "verso" : "frente"} tamanho="tela" alt="" />
          </button>
          {arte.temVerso && (
            <button type="button" className="mont-virar" onClick={() => setVerso(v => !v)}>{verso ? "Ver frente" : "Ver verso"}</button>
          )}
        </div>
      ) : estado === "nao-achou" ? (
        <form className="pp-carta mont-vazia" onSubmit={corrigir}>
          <label htmlFor={`nome-${linha.chave}`}>Carta não encontrada</label>
          <input id={`nome-${linha.chave}`} name="nome" defaultValue={linha.nome} />
          <button type="submit" className="pp-botao">Procurar</button>
        </form>
      ) : (
        <div className="pp-carta mont-vazia">{estado === "falhou" ? "A busca não respondeu" : "Procurando"}</div>
      )}
      <p className="mont-nome">{linha.nome}</p>
      <p className="mont-origem">{arte ? origem(arte) : "\u00a0"}</p>
      <div className="mont-conta" role="group" aria-label={`Cópias de ${linha.nome}`}>
        <button type="button" onClick={() => aoContar(linha.quantidade - 1)} aria-label={linha.quantidade === 1 ? `Tirar ${linha.nome} da lista` : "Uma cópia a menos"}>−</button>
        <output>{linha.quantidade}</output>
        <button type="button" onClick={() => aoContar(linha.quantidade + 1)} aria-label="Uma cópia a mais">+</button>
      </div>
    </li>
  )
}

export function origem(a: Arte): string {
  const fonte = fonteDe(a)
  if (fonte === "Sua arte") return "Sua imagem"
  if (fonte === "Scryfall") return [a.set, a.artista].filter(Boolean).join(", ") || "Scryfall"
  // Os nomes do MPC Fill trazem a versão entre parênteses: "Sol Ring (Extended Dom)".
  const versao = /\(([^)]+)\)\s*$/.exec(a.nome)?.[1]
  return versao ? `MPC Fill, ${versao}` : "MPC Fill"
}
