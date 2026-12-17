import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { createTelemetry } from '../../server/services/ops/telemetry'

// Static checks only: Docker is not available to the factory, the owner runs it by hand (T-030).
const ROOT = resolve(__dirname, '../..')
const COMPOSE = 'docker-compose.observability.yml'
const text = (file: string) => readFileSync(resolve(ROOT, file), 'utf8')

interface Service {
  image?: string
  profiles?: string[]
  ports?: string[]
  volumes?: string[]
  environment?: Record<string, string> | string[]
  depends_on?: string[] | Record<string, unknown>
  command?: string[] | string
  privileged?: boolean
  network_mode?: string
  [key: string]: unknown
}
const compose = parse(text(COMPOSE)) as { services: Record<string, Service>, [key: string]: unknown }
const services = Object.entries(compose.services)

describe('observability compose file', () => {
  it('has services, and none of them starts without the observability profile', () => {
    expect(services.length).toBeGreaterThan(0)
    for (const [name, service] of services) expect(service.profiles, name).toEqual(['observability'])
  })

  it('pins every image to a fixed version, never latest and never untagged', () => {
    for (const [name, service] of services) {
      expect(service.image, name).toMatch(/^[a-z0-9./-]+:\d+\.\d+\.\d+(?:[-.\w]*)?$/)
      expect(service.image, name).not.toMatch(/:latest$|@sha256:?$/)
    }
  })

  it('has no secrets and no credentials in the file', () => {
    const raw = text(COMPOSE) + text('observability/otel-collector.yaml')
    for (const pattern of [/\bsk-[A-Za-z0-9_-]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/])
      expect(raw).not.toMatch(pattern)
    for (const [name, service] of services) {
      const env = Array.isArray(service.environment)
        ? service.environment.map(entry => entry.split(/=(.*)/s).slice(0, 2) as [string, string])
        : Object.entries(service.environment ?? {})
      for (const [key, value] of env) {
        if (/KEY|TOKEN|PASSWORD|SECRET/i.test(key)) expect(String(value ?? ''), `${name}.${key}`).toMatch(/^$|^\$\{[A-Z_]+\}$/)
      }
    }
  })

  it('mounts only files and folders inside the repository, read-only, and never the Docker socket', () => {
    for (const [name, service] of services) {
      expect(service.privileged, name).toBeFalsy()
      expect(service.network_mode, name).toBeUndefined()
      for (const volume of service.volumes ?? []) {
        const [host, , mode] = volume.split(':')
        expect(host, `${name}: ${volume}`).toBeTruthy()
        expect(host, `${name}: ${volume}`).not.toMatch(/docker\.sock|^~|^\$/)
        expect(isAbsolute(host!), `${name}: ${volume}`).toBe(false)
        const inside = relative(ROOT, resolve(ROOT, host!))
        expect(inside.startsWith('..'), `${name}: ${volume}`).toBe(false)
        expect(mode, `${name}: ${volume}`).toBe('ro')
      }
    }
  })

  it('publishes ports on the loopback address only and keeps the OTLP ports inside the compose network', () => {
    for (const [name, service] of services) {
      for (const port of service.ports ?? []) {
        expect(port, name).toMatch(/^127\.0\.0\.1:\d+:\d+$/)
        expect(port, name).not.toMatch(/:(4317|4318)$/)
      }
    }
  })

  it('refers only to services that exist and to files that exist', () => {
    for (const [name, service] of services) {
      const needs = Array.isArray(service.depends_on) ? service.depends_on : Object.keys(service.depends_on ?? {})
      for (const dependency of needs) expect(compose.services[dependency], `${name} -> ${dependency}`).toBeDefined()
      for (const volume of service.volumes ?? []) {
        const host = volume.split(':')[0]!
        // The log folder is created by the owner while running the app; it lives in the ignored .data folder.
        if (host.startsWith('./.data/')) expect(text('.gitignore')).toMatch(/^\.data\/$/m)
        else expect(existsSync(resolve(ROOT, host)), host).toBe(true)
      }
    }
  })
})

describe('collector configuration', () => {
  const collector = parse(text('observability/otel-collector.yaml')) as {
    receivers: Record<string, { include?: string[], operators?: Array<Record<string, unknown>> }>
    exporters: Record<string, { endpoint?: string }>
    service: { pipelines: Record<string, { receivers: string[], exporters: string[] }> }
  }

  it('reads the application log file and ships it to the Grafana container as OTLP logs', () => {
    expect(Object.keys(collector.receivers)).toEqual(['filelog'])
    expect(collector.service.pipelines.logs).toEqual({ receivers: ['filelog'], exporters: ['otlphttp'] })
    expect(collector.exporters.otlphttp!.endpoint).toMatch(/^http:\/\/lgtm:4318$/)
    // The path inside the container is the one the compose file mounts.
    const mounted = compose.services.collector!.volumes!.map(v => v.split(':')[1])
    const include = collector.receivers.filelog!.include![0]!
    expect(mounted.some(dir => include.startsWith(`${dir}/`)), include).toBe(true)
  })

  it('does not publish anything and does not export to a public endpoint', () => {
    expect(JSON.stringify(collector.exporters)).not.toMatch(/https:\/\/|\d+\.\d+\.\d+\.\d+/)
    expect(compose.services.collector!.ports ?? []).toEqual([])
  })

  it('maps the fields that the application really logs (T-027)', () => {
    const lines: string[] = []
    createTelemetry({ log: line => lines.push(line) }).record({ op: 'translate', roomId: 'abcdefghijkl', outcome: 'ok', latencyMs: 3 })
    const logged = JSON.parse(lines[0]!)
    const config = text('observability/otel-collector.yaml')
    for (const [field, mapped] of [['ts', 'attributes.ts'], ['level', 'attributes.level'], ['traceId', 'attributes.traceId']] as const) {
      expect(logged, field).toHaveProperty(field)
      expect(config, field).toContain(mapped)
    }
    expect(logged.traceId).toMatch(/^[0-9a-f]{32}$/) // a valid OpenTelemetry trace id
    expect(Date.parse(logged.ts)).not.toBeNaN()
  })
})

describe('instructions', () => {
  it('README tells how to start, stop and what to expect, and says it is optional and local', () => {
    const readme = text('README.md')
    expect(readme).toContain('docker compose -f docker-compose.observability.yml --profile observability up')
    expect(readme).toContain('docker compose -f docker-compose.observability.yml --profile observability down')
    expect(readme).toMatch(/127\.0\.0\.1:3001/)
    expect(readme).toMatch(/не потрібен.*Render|Render.*не потрібен/s)
  })

  it('does not touch production: no Dockerfile is added and the app start command is unchanged', () => {
    expect(existsSync(resolve(ROOT, 'Dockerfile'))).toBe(false)
    expect(JSON.parse(text('package.json')).scripts.start).toBe('node .output/server/index.mjs')
  })
})
