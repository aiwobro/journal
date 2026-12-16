'use client'
import {Header} from '../Browse'
export default function ErrorView({reset}:{reset:()=>void}){
  return <><Header timeline root="/"/><main className="gate"><section role="alert">
    <h1>时光暂时无法读取</h1><button onClick={()=>reset()}>重新加载</button><a href="/">返回首页</a>
  </section></main></>
}
