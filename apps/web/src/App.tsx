import { BrowserRouter, Routes, Route } from 'react-router-dom'
import AppLayout from '@/components/layout/AppLayout'
import Dashboard from '@/pages/Dashboard'
import MarketDetail from '@/pages/MarketDetail'
import Login from '@/pages/Login'
import LadderSimulator from '@/pages/LadderSimulator'
import Settings from '@/pages/Settings'
import Trades from '@/pages/Trades'
import TradeDetail from '@/pages/TradeDetail'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/market/:symbol" element={<MarketDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/ladder" element={<LadderSimulator />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/trades" element={<Trades />} />
          <Route path="/trades/:id" element={<TradeDetail />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
