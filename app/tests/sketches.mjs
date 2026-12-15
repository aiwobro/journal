// Two original instrumental sketches. Synthesize a small mono PCM blob only on
// first play. No third-party recordings, embedded songs, requests or CMS data.
const cache=new Map()
const sketches=[
  {beat:0.62,chords:[[48,55,64,71],[45,52,60,67],[41,48,57,64],[43,50,59,62]],
   line:[76,79,83,81,79,76,74,72, 72,76,79,81,84,79,76,0, 77,81,79,76,72,76,74,0, 71,74,79,83,81,79,74,0]},
  {beat:0.73,chords:[[38,45,54,61],[42,49,57,64],[43,50,59,66],[45,52,61,64]],
   line:[69,76,73,0,66,69,73,76, 78,76,73,69,73,0,68,69, 71,74,78,81,83,81,78,74, 73,76,81,78,76,73,69,0]},
]
export const durations=sketches.map(s=>s.beat*64+3)
export function sketch(id){
  if(cache.has(id))return cache.get(id)
  const {beat,line,chords}=sketches[+id]
  const rate=16000,frames=Math.floor(durations[+id]*rate)
  const samples=new Float32Array(frames)
  function note(start,midi,gain,decay){
    if(!midi)return
    const pos=Math.round(start*rate)
    const step=2*Math.PI*440*2**((midi-69)/12)/rate
    const fade=Math.exp(-1/(decay*rate))
    for(let j=0;j<rate*3 && pos+j<frames;j++){
      const p=j*step
      samples[pos+j]+=gain*Math.min(1,j/330,(rate*3-j)/2400)*(Math.sin(p)+.22*Math.sin(p*2.003)+.07*Math.sin(p*3))
      gain*=fade
    }
  }
  for(let i=0;i<64;i++){
    const chord=chords[Math.floor(i/8)%4]
    if(i%4===0)note(i*beat,chord[0],.115,1.26)
    note(i*beat,line[i%32],.17,.67)
    note((i+.5)*beat,chord[[1,2,3,2,1,3,2,3][i%8]],.095,.58)
    if(i>=32&&i%4===2&&line[i%32])note((i+.25)*beat,line[i%32]+12,.042,.93)
  }
  const bytes=new ArrayBuffer(44+frames*2),v=new DataView(bytes)
  const word=(p,n)=>v.setUint32(p,n,true)
  function ascii(p,s){for(const c of s)v.setUint8(p++,c.charCodeAt(0))}
  ascii(0,'RIFF');word(4,bytes.byteLength-8);ascii(8,'WAVEfmt ');word(16,16)
  word(20,65537);word(24,rate);word(28,rate*2);word(32,16*65536+2);ascii(36,'data');word(40,frames*2)
  for(let i=0;i<frames;i++)v.setInt16(44+2*i,Math.max(-1,Math.min(1,samples[i]))*31000,true)
  const src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
  cache.set(id,src)
  return src
}
