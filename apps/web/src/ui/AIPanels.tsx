// The local-AI panels, shipped together: they share the Ollama and ComfyUI client.
import { useStorePick } from '../store/useStore'
import Assistant from './Assistant'
import Restyle from './Restyle'

export default function AIPanels() {
  const { assistantOpen, restyleOpen, mode } = useStorePick('assistantOpen', 'restyleOpen', 'mode')
  return <>{assistantOpen && <Assistant />}{restyleOpen && mode !== 'plan' && mode !== 'capture' && <Restyle />}</>
}
