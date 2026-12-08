import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { SignInChoices } from '../components/shared/SignInChoices'

export const Route = createFileRoute('/login')({
  component: LoginPage,
})

// Temporary outage behavior: explicit choice instead of an immediate WorkOS
// redirect (unreachable while their side is down). A successful shared-password
// sign-in lands on the homepage, where the signed-in CTA leads into the
// workspace. Revert to auto-redirect when the temp auth is removed.
function LoginPage() {
  const navigate = useNavigate()

  return (
    <div className="grid min-h-svh place-items-center bg-bg px-6 py-12">
      <SignInChoices onAuthenticated={() => void navigate({ to: '/' })} />
    </div>
  )
}
