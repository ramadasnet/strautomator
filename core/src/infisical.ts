interface InfisicalSecret {
    secretKey: string
    secretValue: string
}

export async function loadInfisicalSecrets(env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
    const {STR_INFISICAL_CLIENT_ID: clientId, STR_INFISICAL_CLIENT_SECRET: clientSecret, STR_INFISICAL_PROJECT_ID: projectId} = env
    if (!clientId) return []
    if (!clientSecret || !projectId) {
        throw new Error("STR_INFISICAL_CLIENT_SECRET and STR_INFISICAL_PROJECT_ID are required when STR_INFISICAL_CLIENT_ID is set")
    }
    const siteUrl = env.STR_INFISICAL_SITE_URL || "https://app.infisical.com"

    const login = await fetch(new URL("/api/v1/auth/universal-auth/login", siteUrl), {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({clientId, clientSecret}),
        signal: AbortSignal.timeout(10_000)
    })
    if (!login.ok) throw new Error(`Infisical login failed: ${login.status}`)
    const {accessToken} = (await login.json()) as {accessToken: string}

    const query = new URLSearchParams({projectId, environment: env.STR_INFISICAL_ENVIRONMENT || "prod", secretPath: env.STR_INFISICAL_SECRET_PATH || "/"})
    const response = await fetch(new URL(`/api/v4/secrets?${query}`, siteUrl), {headers: {Authorization: `Bearer ${accessToken}`}, signal: AbortSignal.timeout(10_000)})
    if (!response.ok) throw new Error(`Infisical secrets request failed: ${response.status}`)
    const {secrets, imports = []} = (await response.json()) as {secrets: InfisicalSecret[]; imports?: {secrets: InfisicalSecret[]}[]}

    const values = new Map([...imports.flatMap((item) => item.secrets), ...secrets].map(({secretKey, secretValue}) => [secretKey, secretValue]))
    const loadedKeys: string[] = []
    for (const [key, value] of values) {
        if (key !== "CLOUDFLARE_API_TOKEN" && (!key.startsWith("STR_") || key.startsWith("STR_INFISICAL_") || key === "STR_APP_STARTED")) continue
        if (!env[key]) {
            env[key] = value
            loadedKeys.push(key)
        }
    }
    delete env.STR_INFISICAL_CLIENT_SECRET
    return loadedKeys
}
