"use client"

import { useEffect, useRef, useState } from "react"
import { fonteDe, type Arte } from "@/lib/proposta/arte"
import { buscarOpcoes } from "@/lib/proposta/busca"
import type { LinhaDeck } from "@/lib/proposta/deck"
import { Carta } from "../Carta"
import { origem } from "./Montador"

/** Até onde o filtro carrega sozinho, para uma floresta com mais de mil artes não travar o celular. */
const LIMITE_DO_FILTRO = 1000

export function Opcoes({ linha, aoEscolher, aoSeparar, aoEnviar, aoFechar }: {
  linha: LinhaDeck
  aoEscolher: (arte: Arte) => void
  aoSeparar: () => void
  aoEnviar: (arquivo: File) => void
  aoFechar: () => void
}) {
  const janela = useRef<HTMLDialogElement>(null)
  const [artes, setArtes] = useState<Arte[]>([])
  const [total, setTotal] = useState<Record<string, number>>({})
  const [pagina, setPagina] = useState(0)
  const [temMais, setTemMais] = useState(false)
  const [semResposta, setSemResposta] = useState<string[]>([])
  const [estado, setEstado] = useState<"carregando" | "parado" | "falhou">("carregando")
  const [fonte, setFonte] = useState<"todas" | "Scryfall" | "MPC Fill">("todas")
  const [filtro, setFiltro] = useState("")

  useEffect(() => {
    const j = janela.current
    if (j && !j.open) j.showModal()
  }, [])

  useEffect(() => {
    let vivo = true
    setEstado("carregando")
    buscarOpcoes(linha.nome, linha.tipo, pagina, linha.set)
      .then(p => {
        if (!vivo) return
        setArtes(as => {
          const vistas = new Set(as.map(a => a.id))
          return [...as, ...p.artes.filter(a => !vistas.has(a.id))]
        })
        setTotal(p.total)
        setTemMais(p.temMais)
        setSemResposta(p.semResposta)
        setEstado("parado")
      })
      .catch(() => { if (vivo) setEstado("falhou") })
    return () => { vivo = false }
  }, [linha.nome, linha.tipo, linha.set, pagina])

  const busca = filtro.trim().toLowerCase()
  // O filtro vale para todas as artes, então traz as páginas que faltam.
  useEffect(() => {
    if (busca !== "" && temMais && estado === "parado" && artes.length < LIMITE_DO_FILTRO) setPagina(p => p + 1)
  }, [busca, temMais, estado, artes.length])

  const visiveis = artes.filter(a =>
    (fonte === "todas" || fonteDe(a) === fonte) &&
    (busca === "" || [a.set, a.artista, a.nome].some(v => v?.toLowerCase().includes(busca))))
  const somaTotal = Object.values(total).reduce((s, n) => s + n, 0)

  return (
    <dialog
      ref={janela}
      className="opc"
      aria-labelledby="opc-titulo"
      onClose={aoFechar}
      onClick={e => { if (e.target === janela.current) janela.current?.close() }}
    >
      <div className="opc-dentro">
        <header>
          <div className="opc-titulo">
            <h2 id="opc-titulo">{linha.nome}</h2>
            <button type="button" className="pp-botao" onClick={() => janela.current?.close()}>Fechar</button>
          </div>
          <div className="opc-filtros">
            <input
              type="search"
              value={filtro}
              onChange={e => setFiltro(e.target.value)}
              placeholder="Coleção, artista ou versão"
              aria-label="Filtrar artes"
            />
            <fieldset className="pp-escolha">
              <legend className="so-leitor">Fonte</legend>
              {(["todas", "Scryfall", "MPC Fill"] as const).map(f => (
                <label key={f}>
                  <input type="radio" name="opc-fonte" checked={fonte === f} onChange={() => setFonte(f)} />
                  <span>{f === "todas" ? "Todas" : f}{f !== "todas" && total[f] !== undefined ? ` ${total[f]}` : ""}</span>
                </label>
              ))}
            </fieldset>
          </div>
          <div className="opc-extras">
            {linha.quantidade > 1 && (
              <button type="button" className="pp-link" onClick={aoSeparar}>Separar cópia</button>
            )}
            <label className="pp-link">
              Enviar imagem
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="so-leitor"
                onChange={e => { const f = e.target.files?.[0]; if (f) aoEnviar(f) }}
              />
            </label>
          </div>
        </header>
        <div className="opc-corpo">
          {semResposta.length > 0 && <p className="pp-aviso atencao">{semResposta.join(" e ")} não respondeu agora. Feche e abra de novo para tentar outra vez.</p>}
          <ul className="opc-grade">
            {visiveis.map(a => (
              <li key={a.id}>
                <button type="button" aria-pressed={a.id === linha.arte?.id} onClick={() => aoEscolher(a)}>
                  <Carta arte={a} tamanho="miniatura" alt={`${a.nome}, ${origem(a)}`} />
                  <span className="opc-origem">{origem(a)}</span>
                </button>
              </li>
            ))}
          </ul>
          {estado === "carregando" && <p className="pp-fraco" aria-live="polite">Carregando artes</p>}
          {estado === "falhou" && <p className="pp-aviso atencao">As artes não carregaram. Feche e abra de novo para tentar outra vez.</p>}
          {estado === "parado" && visiveis.length === 0 && <p className="pp-fraco">Nenhuma arte com esse filtro.</p>}
          {estado === "parado" && temMais && (
            <div className="opc-mais">
              <span className="pp-fraco">{artes.length} de {somaTotal} artes</span>
              <button type="button" className="pp-botao" onClick={() => setPagina(p => p + 1)}>Ver mais</button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}
