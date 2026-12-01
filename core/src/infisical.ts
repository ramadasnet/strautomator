interface InfisicalSecret {
    secretKey: string
    secretValue: string
}

interface InfisicalSettings {
    clientId: string | null
    clientSecret: string | null
    projectId: string | null
    environment: string
    secretPath: string
    siteUrl: string
    timeout: number
}

export async function loadInfisicalSecrets(config: InfisicalSettings, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
    if (!config?.clientId) return []
    const {clientId, clientSecret, projectId, siteUrl, environment, secretPath, timeout} = config
    if (!clientSecret || !projectId) {
        throw new Error("infisical.clientSecret and infisical.projectId are required when infisical.clientId is set")
    }

    const login = await fetch(new URL("/api/v1/auth/universal-auth/login", siteUrl), {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({clientId, clientSecret}),
        signal: AbortSignal.timeout(timeout)
    })
    if (!login.ok) throw new Error(`Infisical login failed: ${login.status}`)
    const {accessToken} = (await login.json()) as {accessToken: string}

    const query = new URLSearchParams({projectId, environment, secretPath})
    const response = await fetch(new URL(`/api/v4/secrets?${query}`, siteUrl), {headers: {Authorization: `Bearer ${accessToken}`}, signal: AbortSignal.timeout(timeout)})
    if (!response.ok) throw new Error(`Infisical secrets request failed: ${response.status}`)
    const {secrets, imports = []} = (await response.json()) as {secrets: InfisicalSecret[]; imports?: {secrets: InfisicalSecret[]}[]}

    const values = new Map([...imports.flatMap((item) => item.secrets), ...secrets].map(({secretKey, secretValue}) => [secretKey, secretValue]))
    const loadedKeys: string[] = []
    for (const [key, value] of values) {
        if (!/^STR_[a-z][A-Za-z0-9]*(?:_[A-Za-z0-9-]+)+$/.test(key) || key.startsWith("STR_infisical_")) continue
        if (!env[key]) {
            env[key] = value
            loadedKeys.push(key)
        }
    }
    delete env.STR_infisical_clientSecret
    return loadedKeys
}
