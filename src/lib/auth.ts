import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/db'
import { authConfig } from './auth.config'

// Fingerprint of the stored password hash, kept in the session token. Changing or resetting a
// password changes it, which invalidates every session issued before (see currentUser in tenant.ts).
export const passwordVersion = (hash: string) => createHash('sha256').update(hash).digest('hex').slice(0, 16)

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null

        const user = await prisma.user.findUnique({
          where: { email: (credentials.email as string).trim().toLowerCase() },
          include: { transporter: true, owner: true },
        })

        if (!user) return null

        const passwordMatch = await bcrypt.compare(
          credentials.password as string,
          user.password
        )

        if (!passwordMatch) return null

        return {
          id: user.id,
          email: user.email,
          role: user.role,
          transporterId: user.transporterId,
          transporterName: user.transporter?.name ?? null,
          mustChangePassword: user.mustChangePassword,
          ownerId: user.owner?.id ?? null,
          pwv: passwordVersion(user.password),
        }
      },
    }),
  ],
})
