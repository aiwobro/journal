import {atlas} from '../../../publishedTravel'
import {Travel} from '../Travel'

export default async function MapPage(){
  return <Travel atlas={await atlas()}/>
}
