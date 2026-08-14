import type { NewApiService } from './service.js'
import type { OAuthService } from 'dsh-oauth'

declare module '@deepseek-ai/cordis' {
  interface Context {
    oauth: OAuthService
    newapiOAuth: NewApiService
  }
}

