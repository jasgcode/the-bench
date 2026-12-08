import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useAuth } from '@workos-inc/authkit-react'

export const Route = createFileRoute('/register')({
  component: RegisterPage,
})

function RegisterPage() {
  const { signUp } = useAuth()

  useEffect(() => {
    signUp()
  }, [signUp])

  return <div className="p-8 text-center text-muted">Redirecting to registration...</div>
}
