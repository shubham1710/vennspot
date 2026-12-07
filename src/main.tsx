import ReactDOM from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import './index.css'
import App from './App'
import { JoinPage } from './components/JoinPage'
import { PollPage } from './components/PollPage'

const pollId = window.location.pathname.match(/^\/poll\/([a-z0-9]{4,16})\/?$/)?.[1]
const joinId = window.location.pathname.match(/^\/join\/([a-z0-9]{4,16})\/?$/)?.[1]

ReactDOM.createRoot(document.getElementById('root')!).render(
  joinId ? <JoinPage groupId={joinId} /> : pollId ? <PollPage pollId={pollId} /> : <App />,
)
