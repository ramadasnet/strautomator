// Strautomator Core: Mailer

import {isDeepStrictEqual} from "node:util"
import {EmailSendingOptions} from "./types"
import {EmailBaseTemplate, EmailTemplates} from "./templates"
import jaul from "jaul"
import logger from "anyhow"
import nodemailer = require("nodemailer")
import type SMTPTransport from "nodemailer/lib/smtp-transport"
const settings = require("setmeup").settings

/**
 * Email manager.
 */
export class Mailer {
    private constructor() {}
    private static _instance: Mailer
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    /**
     * The main SMTP transporter.
     */
    private client: nodemailer.Transporter = null

    /**
     * The fallback SMTP client.
     */
    private clientFallback: nodemailer.Transporter = null

    // INIT
    // --------------------------------------------------------------------------

    /**
     * Init the Email Manager.
     * @param quickStart If true, will not validate SMTP connection, default is false.
     * @param defaultSmtp The primary SMTP profile from core/settings.json, before overrides.
     */
    init = async (quickStart?: boolean, defaultSmtp?: SMTPTransport.Options): Promise<void> => {
        try {
            if (settings.mailer.disabled) {
                logger.warn("Mailer.init", "Disabled on settings, emails will not be sent")
                return
            }

            if (!settings.mailer.from) {
                throw new Error("Missing the mailer.from setting")
            }
            if (!settings.mailer.smtp) {
                throw new Error("Missing the mailer.smtp server settings")
            }
            let smtp = settings.mailer.smtp
            if (!smtp.auth?.pass && process.env.CLOUDFLARE_API_TOKEN && smtp.host === "smtp.mx.cloudflare.net" && isDeepStrictEqual({...smtp, auth: {...smtp.auth, pass: null}}, {...defaultSmtp, auth: {...defaultSmtp?.auth, pass: null}})) {
                smtp = {...smtp, auth: {...smtp.auth, pass: process.env.CLOUDFLARE_API_TOKEN}}
            }
            if (!smtp.auth?.user || !smtp.auth.pass) {
                throw new Error("Missing user or pass on mailer.smtp.auth settings")
            }

            // Create and test the SMTP client.
            this.client = nodemailer.createTransport(smtp)

            // Validate connection only if quickStart was not set.
            if (!quickStart) {
                try {
                    await this.client.verify()
                } catch (ex) {
                    logger.error("Mailer.init", `Could not verify connection to ${smtp.host} ${smtp.port}, but will proceed anyways`, ex)
                }
            }

            logger.info("Mailer.init", `SMTP: ${smtp.host}:${smtp.port}`)

            // Fallback defined? Instantiate it.
            const fallbackSettings = settings.mailer.smtpFallback
            if (fallbackSettings?.auth?.user && fallbackSettings?.auth?.pass) {
                const smtpFallback = settings.mailer.smtpFallback
                this.clientFallback = nodemailer.createTransport(smtpFallback)

                logger.info("Mailer.init", `Fallback SMTP: ${smtpFallback.host}:${smtpFallback.port}`)
            }

            // BCC set?
            if (settings.mailer.bcc) {
                logger.info("Mailer.init", `BCC: ${settings.mailer.bcc}`)
            }
        } catch (ex) {
            logger.error("Mailer.init", ex)
        }
    }

    // METHODS
    // --------------------------------------------------------------------------

    /**
     * Sends an email.
     * @param options Email sending options.
     */
    send = async (options: EmailSendingOptions): Promise<void> => {
        if (settings.mailer.disabled) {
            logger.warn("Mailer.send", "Disabled on settings, will not send", options.to, options.subject)
            return
        }
        if (!this.client) {
            logger.warn("Mailer.send", "SMTP client was not initialized properly", options.to, options.subject)
            return
        }

        let body: string = options.body
        let subject: string = options.subject
        let sendingOptions: nodemailer.SendMailOptions
        let client: nodemailer.Transporter
        let clients = [this.client]
        if (this.clientFallback) {
            clients.push(this.clientFallback)
        }

        try {
            const template = options.template ? EmailTemplates[options.template] : null

            // If a template was passed, make sure it's valid.
            if (!template && options.template) {
                throw new Error(`Invalid template: ${options.template}`)
            }

            // Extract body and subject.
            if (template) {
                if (template.body) {
                    body = template.body
                }
                if (template.subject) {
                    subject = template.subject
                }
            }

            // Make sure all necessary fields are filled in.
            if (!options.to) {
                throw new Error(`Missing 'to' address`)
            }
            if (!body) {
                throw new Error(`Missing email body`)
            }
            if (!subject) {
                throw new Error(`Missing email subject`)
            }

            // Data was passed? Replace tags in body and subject.
            if (options.data) {
                if (template?.tags) {
                    const entries = Object.entries(template.tags)
                    let tag: string
                    let values: any

                    // If the template has its own tags, replace them with
                    // the correct value based on the ID sent via the data.
                    for ([tag, values] of entries) {
                        const dataTag = options.data[tag]
                        if (dataTag) {
                            options.data[tag] = values[dataTag] || ""
                        }
                    }
                }

                // Replace keywords on the email template and subject.
                body = jaul.data.replaceTags(body, options.data)
                subject = jaul.data.replaceTags(subject, options.data)
            }

            // Replace default keywords (from app).
            const defaultTags = {
                appUrl: settings.app.url,
                appTitle: settings.app.title
            }

            // Append body to the base HTML template.
            body = EmailBaseTemplate.replace("${contents}", body)
            body = jaul.data.replaceTags(body, defaultTags)
            subject = jaul.data.replaceTags(subject, defaultTags)

            // Send options.
            sendingOptions = {
                from: `"${settings.app.title}" <${options.from || settings.mailer.from}>`,
                to: options.to,
                subject: subject,
                html: body
            }

            // BCC defined on settings?
            if (settings.mailer.bcc) {
                sendingOptions.bcc = settings.mailer.bcc
            }

            // Rudimentary load balancer if a fallback SMTP is set.
            client = options.loadbalance && this.clientFallback ? (Math.random() < 0.99999 ? clients.pop() : clients.shift()) : clients.shift()
            await client.sendMail(sendingOptions)

            // User ID was passed on data? Use it on the log.
            if (options.data?.userId) {
                logger.info("Mailer.send", `User ${options.data.userId}`, options.to, subject)
            } else {
                logger.info("Mailer.send", options.to, subject)
            }
        } catch (ex) {
            if (clients.length > 0 && sendingOptions?.html) {
                logger.error("Mailer.send", options.to, subject, ex, "Will try a fallback SMTP")

                // Try again using the fallback SMTP client.
                try {
                    await clients.pop().sendMail(sendingOptions)
                    logger.info("Mailer.send.fallback", options.to, subject)
                } catch (fallbackEx) {
                    logger.error("Mailer.send.fallback", options.to, subject, fallbackEx)
                    logger.warn("Mailer.send", options.to, subject, body)
                }
            } else {
                logger.error("Mailer.send", options.to, subject, ex)
            }
        }
    }
}

// Exports...
export default Mailer.Instance
