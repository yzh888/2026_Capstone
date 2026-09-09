export type UserRole = 'customer' | 'provider' | 'admin';
export interface User { id: string; email: string; phone: string | null; displayName: string; accountStatus: string; roles: UserRole[]; createdAt: string; updatedAt: string }
export interface AuthTokens { accessToken: string; refreshToken: string; tokenType: string; accessExpiresIn: string; refreshExpiresIn: string }
export interface AuthSession { user: User; tokens: AuthTokens }
export interface LoginRequest { email: string; password: string }
export interface RegisterRequest { name: string; email: string; password: string }
export type RegistrationRole = 'customer' | 'provider';
