import type { NewApiService } from './service.js'
import type { AuthorizationService } from '@deepseek-ai/dsh-authorization'
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'

declare module '@deepseek-ai/cordis' {
  interface Context {
    authorization: AuthorizationService
    credentials: CredentialProvider
    newapiOAuth: NewApiService
  }
}
