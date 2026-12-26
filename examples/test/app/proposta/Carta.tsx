"use client"

import { useEffect, useState } from "react"
import { fonteDe, temSangria, urlDaArte, urlPeloServidor, type Arte, type Face, type Tamanho } from "@/lib/proposta/arte"
import { lerArteLocal } from "@/lib/proposta/guardado"

/** A carta como ela sai depois do corte: a sangria das artes do MPC Fill fica escondida. */
export function Carta({ arte, face = "frente", tamanho, alt }: { arte: Arte; face?: Face; tamanho: Tamanho; alt: string }) {
  const direta = urlDaArte(arte.id, tamanho, face)
  const [local, setLocal] = useState<string | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const [sangria, setSangria] = useState(fonteDe(arte) === "MPC Fill")

  useEffect(() => {
    setTentativa(0)
    setSangria(fonteDe(arte) === "MPC Fill")
    if (fonteDe(arte) !== "Sua arte") { setLocal(null); return }
    let url: string | null = null
    let vivo = true
    lerArteLocal(arte.id)
      .then(b => {
        if (!vivo) return
        if (!b) { setTentativa(2); return }
        url = URL.createObjectURL(b)
        setLocal(url)
      })
      .catch(() => { if (vivo) setTentativa(2) })
    return () => { vivo = false; if (url) URL.revokeObjectURL(url) }
    // A arte só muda quando muda o id.
  }, [arte.id])

  const src = direta ? (tentativa === 0 ? direta : urlPeloServidor(direta)) : local
  return (
    <span className="pp-carta">
      {tentativa >= 2 ? (
        <span className="pp-carta-aviso">A imagem não carregou</span>
      ) : src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={sangria ? "com-sangria" : undefined}
          onLoad={e => setSangria(temSangria(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))}
          onError={() => setTentativa(t => (direta ? t + 1 : 2))}
        />
      ) : null}
    </span>
  )
}
