import { BrowserRouter, Routes, Route } from 'react-router-dom'
import AppLayout from '@/components/layout/AppLayout'
import Dashboard from '@/pages/Dashboard'
import MarketDetail from '@/pages/MarketDetail'
import Login from '@/pages/Login'
import LadderSimulator from '@/pages/LadderSimulator'
import Settings from '@/pages/Settings'
import Trades from '@/pages/Trades'
import TradeDetail from '@/pages/TradeDetail'
import Backtests from '@/pages/Backtests'
import BacktestDetail from '@/pages/BacktestDetail'
import Bots from '@/pages/Bots'
import BotDetail from '@/pages/BotDetail'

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
          <Route path="/backtests" element={<Backtests />} />
          <Route path="/backtests/:strategyId/:runId" element={<BacktestDetail />} />
          <Route path="/bots" element={<Bots />} />
          <Route path="/bots/:id" element={<BotDetail />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
