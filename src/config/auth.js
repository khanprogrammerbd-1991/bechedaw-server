import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import { getDB } from "./db.js";

let authInstance = null;

export function getAuth() {
  if (authInstance) {
    return authInstance;
  }

  const db = getDB();
  const isProduction = process.env.NODE_ENV === "production";

  authInstance = betterAuth({
    database: mongodbAdapter(db),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    trustedOrigins: [process.env.CLIENT_URL, "http://localhost:3000"].filter(
      Boolean
    ),
    advanced: {
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        sameSite: isProduction ? "none" : "lax",
        secure: isProduction,
        httpOnly: true,
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      autoSignIn: true,
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: true,
        },
        sellerStatus: {
          type: "string",
          required: false,
          defaultValue: "none",
          input: false,
        },
        isBanned: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    plugins: [
      jwt({
        jwt: {
          expirationTime: "7d",
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const safeRole = user.role === "seller" ? "seller" : "user";
            const sellerStatus = safeRole === "seller" ? "pending" : "none";

            return {
              data: {
                ...user,
                role: safeRole,
                sellerStatus,
                isBanned: false,
              },
            };
          },
        },
      },
    },
  });

  return authInstance;
}
