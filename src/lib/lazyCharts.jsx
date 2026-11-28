import { lazy, Suspense } from 'react'

// Recharts (~420 kB) dashboard raqamlaridan keyin yuklanadi: sahifa grafiklarni kutib qolmaydi.
const loadCharts = () => import('../components/charts/DashboardCharts')

function lazyChart(name) {
  const Chart = lazy(() => loadCharts().then((module) => ({ default: module[name] })))
  function LazyChart(props) {
    return (
      <Suspense fallback={<div className="chart-card chart-card-pending" aria-busy="true" />}>
        <Chart {...props} />
      </Suspense>
    )
  }
  LazyChart.displayName = `Lazy(${name})`
  return LazyChart
}

export const RevenueTrendChart = lazyChart('RevenueTrendChart')
export const FinancePieChart = lazyChart('FinancePieChart')
export const AttendanceBarChart = lazyChart('AttendanceBarChart')
export const GroupStudentsChart = lazyChart('GroupStudentsChart')
