import { CHAVE_DECK, lerDeck, type LinhaDeck } from "./deck"

/** A lista fica neste aparelho. Sem espaço ou com armazenamento bloqueado, a tela segue sem salvar. */
export function salvarDeck(linhas: LinhaDeck[]): boolean {
  try {
    localStorage.setItem(CHAVE_DECK, JSON.stringify(linhas))
    return true
  } catch {
    return false
  }
}

export function abrirDeck(): LinhaDeck[] {
  try {
    return lerDeck(JSON.parse(localStorage.getItem(CHAVE_DECK) ?? "[]"))
  } catch {
    return []
  }
}

const BANCO = "cap-proposta"
const ARTES = "artes"

function banco(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.open(BANCO, 1)
    pedido.onupgradeneeded = () => { pedido.result.createObjectStore(ARTES) }
    pedido.onsuccess = () => resolve(pedido.result)
    pedido.onerror = () => reject(pedido.error)
  })
}

async function comArtes<T>(modo: IDBTransactionMode, fazer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await banco()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(ARTES, modo)
      const pedido = fazer(t.objectStore(ARTES))
      t.oncomplete = () => resolve(pedido.result)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  } finally {
    db.close()
  }
}

/** Guarda uma arte da pessoa no próprio aparelho (não sobe para o servidor) e devolve o id dela. */
export async function guardarArte(arquivo: Blob): Promise<string> {
  const id = `local:${crypto.randomUUID().replace(/-/g, "")}`
  await comArtes("readwrite", s => s.put(arquivo, id))
  return id
}

export async function lerArteLocal(id: string): Promise<Blob | null> {
  const v = await comArtes<unknown>("readonly", s => s.get(id) as IDBRequest<unknown>)
  return v instanceof Blob ? v : null
}

/** Apaga as artes que nenhuma linha da lista usa mais. */
export async function limparArtes(emUso: Set<string>): Promise<void> {
  const chaves = await comArtes("readonly", s => s.getAllKeys())
  for (const k of chaves) if (!emUso.has(String(k))) await comArtes("readwrite", s => s.delete(k))
}
