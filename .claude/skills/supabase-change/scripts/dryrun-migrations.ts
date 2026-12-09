import postgres from 'npm:postgres@3.4.7'

const files = Deno.args
if (files.length === 0) {
  console.error('Usage: deno run --allow-net --allow-env --allow-read dryrun-migrations.ts <migration.sql>...')
  Deno.exit(1)
}

const url = Deno.env.get('DB_POOLER_URL') ?? Deno.env.get('SUPABASE_DB_URL')
if (!url) {
  console.error('Set DB_POOLER_URL or SUPABASE_DB_URL (source the repo .env).')
  Deno.exit(1)
}

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} })

class Rollback extends Error {}

let current = ''
try {
  await sql.begin(async (tx) => {
    for (const file of files) {
      current = file
      await tx.unsafe(await Deno.readTextFile(file))
      console.log(`ok   ${file.split('/').pop()}`)
    }
    const [tables] = await tx`select count(*)::int as n from pg_tables where schemaname = 'public'`
    const [policies] = await tx`select count(*)::int as n from pg_policies where schemaname in ('public', 'storage')`
    const jobs = await tx`select jobname, schedule from cron.job order by jobname`
    console.log(`public tables: ${tables.n}, policies: ${policies.n}`)
    console.log(`cron jobs: ${jobs.map((j) => `${j.jobname} (${j.schedule})`).join(', ') || 'none'}`)
    throw new Rollback()
  })
} catch (err) {
  if (err instanceof Rollback) {
    console.log('rolled back: nothing was kept')
  } else {
    const e = err as { message?: string; position?: string; where?: string }
    console.log(`FAIL ${current.split('/').pop()}: ${e.message}${e.position ? ` (at char ${e.position})` : ''}`)
    if (e.where) console.log(`  ${e.where}`)
    Deno.exitCode = 1
  }
} finally {
  await sql.end()
}
