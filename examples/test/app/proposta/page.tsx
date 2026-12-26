import type { Metadata } from "next"
import Link from "next/link"
import type { ReactNode } from "react"
import { Topo } from "./Topo"

export const metadata: Metadata = { title: { absolute: "Proposta para o CardArtPicker" } }

type Esforco = "pequeno" | "médio"

const COMPARA: Array<{ o: string; hoje: string; proposta: string }> = [
  { o: "Imagens da lista de exemplo, com arte de fã", hoje: "17,2 MB", proposta: "0,9 MB" },
  { o: "A mesma lista, com arte oficial", hoje: "6,3 MB", proposta: "0,6 MB" },
  { o: "Altura da página no celular", hoje: "11.655 px", proposta: "2.394 px" },
  { o: "Baixar as cartas pelo celular", hoje: "O botão não aparece", proposta: "Botão fixo no pé da tela" },
  { o: "Folha pronta para imprimir", hoje: "Não tem, só ZIP", proposta: "PDF em tamanho real" },
  { o: "Recarregar a página", hoje: "Perde tudo", proposta: "A lista volta como estava" },
]

function Ganho({ titulo, hoje, proposta, esforco, href, chamada }: {
  titulo: string
  hoje: ReactNode
  proposta: ReactNode
  esforco: Esforco
  href?: string
  chamada?: string
}) {
  return (
    <li className="prop-ganho">
      <h3>{titulo}</h3>
      <dl>
        <div><dt>Hoje</dt><dd>{hoje}</dd></div>
        <div><dt>Proposta</dt><dd>{proposta}</dd></div>
      </dl>
      <p className="prop-pe">
        <span className="pp-fraco">Esforço {esforco}{href ? " para levar à página principal" : ""}</span>
        {href && <Link className="pp-botao" href={href}>{chamada}</Link>}
      </p>
    </li>
  )
}

export default function Pagina() {
  return (
    <>
      <Topo atual="Proposta" />
      <main className="pp-main prop">
        <h1>O que mais melhora o CardArtPicker</h1>
        <p className="prop-abre">
          As melhorias abaixo já funcionam nestas páginas de teste. A página principal continua igual até você decidir.
        </p>

        <div className="prop-tabela">
          <table>
            <thead><tr><th scope="col">Medido</th><th scope="col">Hoje</th><th scope="col">Proposta</th></tr></thead>
            <tbody>
              {COMPARA.map(c => (
                <tr key={c.o}><th scope="row">{c.o}</th><td>{c.hoje}</td><td>{c.proposta}</td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2>Para testar agora, do maior ganho para o menor</h2>
        <ol className="prop-lista">
          <Ganho
            titulo="Funcionar inteiro no celular"
            hoje="Abaixo de 768 px o botão de baixar some, então dá para escolher as artes e não dá para levar. Cada cópia vira um cartão separado, e a arte se troca uma cópia por vez."
            proposta="Duas colunas, cópias juntas com contador e uma barra fixa com o próximo passo. Trocar a arte vale para as quatro cópias; separar uma continua possível."
            esforco="médio"
            href="/proposta/montador"
            chamada="Abrir o montador"
          />
          <Ganho
            titulo="Imagens do tamanho da tela"
            hoje="A grade carrega o arquivo de impressão, com 1.600 px de largura, para mostrar uma carta de 280 px. As oito artes do exemplo pesam 17,2 MB."
            proposta="Uma versão de até 520 px na tela. O arquivo grande só é baixado na hora de gerar o PDF."
            esforco="pequeno"
            href="/proposta/velocidade"
            chamada="Medir a diferença"
          />
          <Ganho
            titulo="PDF pronto para cortar"
            hoje="Só há um ZIP de imagens, sem folha pronta. Montar a folha, acertar os 63 × 88 mm e tirar a sangria das artes de fã fica por conta de quem baixa."
            proposta="Folhas A4, Carta ou A3 em tamanho real, com linhas de corte e verso das cartas de duas faces. O ZIP continua, com ou sem sangria."
            esforco="médio"
            href="/proposta/imprimir"
            chamada="Gerar uma folha"
          />
          <Ganho
            titulo="Lista salva e link para mandar"
            hoje="Recarregar a página, ou o celular fechar a aba, apaga a lista e as artes escolhidas."
            proposta="Tudo fica salvo no aparelho. Um link leva a lista com as mesmas artes para outra pessoa, sem banco de dados e sem conta."
            esforco="pequeno"
            href="/proposta/montador"
            chamada="Montar e copiar o link"
          />
          <Ganho
            titulo="Ler as listas como elas vêm"
            hoje={<>Linha sem número some sem aviso. <code>*F*</code> do Moxfield e <code>[Ramp]</code> do Archidekt entram no nome e a carta não é achada. <code>Fichas:</code> não é reconhecido, e carta de duas faces com o nome inteiro também não.</>}
            proposta="Esses formatos são lidos, em português ou inglês. O que não der para entender aparece na tela, com a linha."
            esforco="pequeno"
            href="/proposta/montador"
            chamada="Colar uma lista"
          />
          <Ganho
            titulo="A arte certa primeiro"
            hoje="Quando o Scryfall falha uma vez, a carta abre com arte de fã e fica assim por 24 horas: no teste, todas as cartas do exemplo estavam assim. E a primeira opção de Lightning Bolt é outra carta, Emeritus of Conflict."
            proposta="Você escolhe começar pela arte oficial ou pela de fã, e o site corrige sozinho. A carta com o nome pedido vem antes das parecidas."
            esforco="pequeno"
            href="/proposta/montador"
            chamada="Ver no montador"
          />
        </ol>

        <h2>Custo e manutenção</h2>
        <ul className="prop-lista simples">
          <Ganho
            titulo="Gerar os arquivos no aparelho"
            hoje="O servidor baixa todas as imagens e monta o ZIP na memória, repetindo o arquivo a cada cópia. O exemplo deu 36,6 MB para 22 cartas."
            proposta="O navegador monta o PDF e o ZIP. O servidor só entra se uma imagem não puder ser lida direto, e aí uma de cada vez."
            esforco="pequeno"
            href="/proposta/imprimir"
            chamada="Testar"
          />
          <Ganho
            titulo="Deixar o servidor dormir sem visitas"
            hoje="Ele fica ligado o mês inteiro. Medi de 115 a 140 MB de memória parado. A US$ 10 por GB ao mês no Railway, dá perto de US$ 1,30 por mês (estimativa)."
            proposta="Ligar o modo Serverless do Railway: ele dorme de 5 a 10 minutos depois da última visita e para de cobrar memória. Em troca, a primeira visita demora mais e pode dar erro uma vez. Não está ligado, é decisão sua."
            esforco="pequeno"
          />
          <Ganho
            titulo="Atualizar as artes do MPC Fill"
            hoje="O índice é de 14 de maio de 2026. Coleções lançadas depois só têm a arte oficial."
            proposta="Rodar a atualização em /admin agora e repetir todo mês. Precisa da sua senha de lá."
            esforco="pequeno"
          />
          <Ganho
            titulo="Publicação que não trava à toa"
            hoje="A correção do limite do Scryfall foi aceita em 22 de dezembro e não subiu na hora: a página de demonstração do repositório não conseguiu baixar uma fonte do Google, e o Railway pulou a publicação."
            proposta="Guardar as fontes no repositório, para a publicação não depender do Google."
            esforco="pequeno"
          />
          <Ganho
            titulo="Título e idioma"
            hoje="A aba e o link compartilhado dizem “cardartpicker — test”, e a tela está em inglês."
            proposta="Nome, descrição e imagem para o link, e tela em português, como nas páginas de teste."
            esforco="pequeno"
          />
        </ul>

        <h2>Como medi</h2>
        <p className="pp-fraco">
          A lista é a de exemplo da página inicial, com 22 cartas, aberta em 26 de dezembro de 2026 em um navegador que
          simula um iPhone 13. Hoje ela abre 8 artes, e a proposta abre 9, porque acha também a carta de duas faces.
          A memória foi medida com o mesmo código fora do Railway. O esforço e o custo por mês são estimativas.
        </p>
      </main>
    </>
  )
}
