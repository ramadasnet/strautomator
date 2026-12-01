import assert from "node:assert/strict"
import path from "node:path"
import {test} from "node:test"
import nodemailer = require("nodemailer")
import setmeup = require("setmeup")
import mailer from "./index"

test("Cloudflare SMTP token applies only to the default primary profile without an explicit password", async (t) => {
    const defaults = setmeup.newInstance().load(path.join(__dirname, "../../settings.json")).mailer
    const transports = t.mock.method(nodemailer, "createTransport", () => ({}))
    const originalToken = process.env.CLOUDFLARE_API_TOKEN
    const originalSettings = setmeup.settings.mailer
    process.env.CLOUDFLARE_API_TOKEN = "shared-token"
    t.after(() => {
        if (originalToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN
        else process.env.CLOUDFLARE_API_TOKEN = originalToken
        setmeup.settings.mailer = originalSettings
    })

    setmeup.settings.mailer = structuredClone(defaults)
    setmeup.settings.mailer.smtp.auth.pass = "explicit-token"
    await mailer.init(true)
    assert.equal(transports.mock.calls[0].arguments[0].auth.pass, "explicit-token")

    setmeup.settings.mailer.smtp.auth.pass = null
    setmeup.settings.mailer.smtpFallback.auth.user = "fallback-user"
    await mailer.init(true)
    assert.equal(transports.mock.callCount(), 2)
    assert.equal(transports.mock.calls[1].arguments[0].auth.pass, "shared-token")
    assert.equal(setmeup.settings.mailer.smtp.auth.pass, null)

    setmeup.settings.mailer.smtp.host = "smtp.example.com"
    await mailer.init(true)
    assert.equal(transports.mock.callCount(), 2)

    setmeup.settings.mailer.smtp.host = defaults.smtp.host
    setmeup.settings.mailer.smtp.service = "gmail"
    await mailer.init(true)
    assert.equal(transports.mock.callCount(), 2)
})
