import {readFileSync} from 'node:fs'
const data=JSON.parse(readFileSync(new URL('../../../docs/art.js',import.meta.url),'utf8').slice('window.ELYN8='.length,-1))
export const refined=data.refined
export function layerBytes(id){
 const source=data.sources[id]
 if(!source?.startsWith('data:image/png;base64,'))throw new Error('Missing runtime texture '+id)
 return Buffer.from(source.split(',')[1],'base64')
}
