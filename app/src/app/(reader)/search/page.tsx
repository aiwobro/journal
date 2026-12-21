import { Header } from '../Browse'
import { Footer } from '../Journal'
import { FindWorks } from './FindWorks'

export const metadata={title:'搜索 · 山外手记'}
export default function SearchPage(){
  return <div id="top">
    <Header root="/"/>
    <main className="discovery">
      <p className="searchOverline">山外手记　/　全站搜索</p>
      <h1>搜索作品</h1>
      <FindWorks/>
    </main>
    <Footer root="/"/>
  </div>
}
