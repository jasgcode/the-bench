import { Navbar } from '../../components/shared/Navbar'
import { useFeatureAvailability } from '../../api/hooks/useFeatureAvailability'
import { Hero } from './components/Hero'
import { Scorecard } from './components/Scorecard'
import { Method } from './components/Method'
import { ClosingCta } from './components/ClosingCta'
import { HomeFooter } from './components/HomeFooter'
import { GetStartedMenu } from './components/GetStartedMenu'

const navLinks = [
  {
    label: 'Platform',
    items: [
      { label: 'Simulator', to: '/' as const },
      { label: 'Case Research (later)', to: '/' as const },
      { label: 'Judge Search (later)', to: '/' as const },
    ],
  },
  {
    label: 'About',
    items: [
      { label: 'About Us', to: '/' as const },
      { label: 'Methodology', to: '/' as const },
    ],
  },
]

export function HomePage() {
  const features = useFeatureAvailability()
  const showPerformanceScore = features.data?.show_performance_score ?? false

  return (
    <div className="min-h-svh bg-bg text-text">
      <Navbar links={navLinks}>
        <GetStartedMenu />
      </Navbar>

      <main>
        <Hero />
        {showPerformanceScore ? <Scorecard /> : null}
        <Method />
        <ClosingCta />
      </main>

      <HomeFooter />
    </div>
  )
}
