import assert from "node:assert/strict"
import {test} from "node:test"
import {loadInfisicalSecrets} from "./infisical"

const credentials = {
    STR_INFISICAL_CLIENT_ID: "client",
    STR_INFISICAL_CLIENT_SECRET: "secret",
    STR_INFISICAL_PROJECT_ID: "project"
}

test("Infisical is skipped without a client ID", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch")
    assert.deepEqual(await loadInfisicalSecrets({}), [])
    assert.equal(fetch.mock.callCount(), 0)
})

test("Infisical requires complete bootstrap credentials when enabled", async () => {
    await assert.rejects(loadInfisicalSecrets({STR_INFISICAL_CLIENT_ID: "client"}), /STR_INFISICAL_CLIENT_SECRET and STR_INFISICAL_PROJECT_ID/)
})

test("Infisical uses STR_ keys, preserves explicit env, and prefers direct secrets over imports", async (t) => {
    const env: NodeJS.ProcessEnv = {
        ...credentials,
        STR_INFISICAL_ENVIRONMENT: "staging",
        STR_INFISICAL_SECRET_PATH: "/server",
        STR_INFISICAL_SITE_URL: "https://infisical.example.com",
        STR_app_title: "explicit"
    }
    const secret = (secretKey: string, secretValue: string) => ({secretKey, secretValue})
    const fetch = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
        assert.equal(url.origin, "https://infisical.example.com")
        if (url.pathname === "/api/v1/auth/universal-auth/login") {
            assert.equal(options.method, "POST")
            assert.deepEqual(JSON.parse(String(options.body)), {clientId: "client", clientSecret: "secret"})
            return Response.json({accessToken: "temporary-token"})
        }
        assert.equal(url.pathname, "/api/v4/secrets")
        assert.deepEqual(Object.fromEntries(url.searchParams), {projectId: "project", environment: "staging", secretPath: "/server"})
        assert.equal(new Headers(options.headers).get("Authorization"), "Bearer temporary-token")
        return Response.json({
            imports: [{secrets: [secret("STR_app_url", "imported"), secret("STR_gcp_projectId", "imported-project")]}],
            secrets: [
                secret("STR_app_url", "direct"),
                secret("STR_app_title", "ignored"),
                secret("SMU_cookie_secret", "ignored"),
                secret("STR_INFISICAL_ENVIRONMENT", "ignored"),
                secret("STR_APP_STARTED", "ignored"),
                secret("CLOUDFLARE_API_TOKEN", "test-token")
            ]
        })
    })
    assert.deepEqual(await loadInfisicalSecrets(env), ["STR_app_url", "STR_gcp_projectId", "CLOUDFLARE_API_TOKEN"])
    assert.equal(fetch.mock.callCount(), 2)
    assert.equal(env.STR_app_url, "direct")
    assert.equal(env.STR_gcp_projectId, "imported-project")
    assert.equal(env.STR_app_title, "explicit")
    assert.equal(env.CLOUDFLARE_API_TOKEN, "test-token")
    assert.equal(env.SMU_cookie_secret, undefined)
    assert.equal(env.STR_APP_STARTED, undefined)
    assert.equal(env.STR_INFISICAL_ENVIRONMENT, "staging")
    assert.equal(env.STR_INFISICAL_CLIENT_SECRET, undefined)
})
