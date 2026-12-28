const PATHS = { model: '/administrator/components/com_config/src/Model/ApplicationModel.php', console: '/libraries/src/Console/SetConfigurationCommand.php' };
const REFERENCES = [
  { kind: 'model', version: '5.4.10', sha256: 'f53ce977b42d0c373660fe4c4cb22313b8ad972809c76afdda266cad01336cee',
    connection: '$revisedDbo = DatabaseDriver::getInstance($options);' },
  // Reviewed 2026-11-24: protected configuration fields changed; database validation is identical.
  { kind: 'model', version: '5.4.11', sha256: 'dc05b2ac5cc820237ad74b1608e833b2bd582e26370eb980c6bc96afc52456b2',
    connection: '$revisedDbo = DatabaseDriver::getInstance($options);' },
  { kind: 'console', version: '5.4.10', sha256: '7de63a108161b5d57414c1f93a49a8889b7aaa8c9dc6c6f886d4aa4da9ff5e95',
    connection: '$db = DatabaseDriver::getInstance($settings);' },
  { kind: 'console', version: '6.2.0', sha256: '7b57dab5a8c1a3215c4febaa8b91a763e67f0fe3a52970da15f0b160759d17cd',
    connection: "$db = (new DatabaseFactory())->getDriver($settings['driver'], $settings);" },
  { kind: 'model', version: '6.2.0', sha256: '4c818d664dccb05f12a19930275cd7b3cc64ad54c7b1a98bfd1e7b6d9314abf3',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  // Reviewed 2026-11-24: form/secret handling and the CLI SSL check changed; database validation is identical.
  { kind: 'model', version: '6.2.1', sha256: 'd60d0b52074a442308cdc52a3ea97f8b378630a8286dcc68c46dc19fde03dfc3',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  // Reviewed 2026-11-05: the Force SSL check skips CLI; database validation is unchanged.
  { kind: 'model', version: '6.2.1-dev', sha256: '3158d8aed9c849f08a6affb8e9f7e3c698c6c0df18cd95764c3e5814c93e4fc9',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  // Reviewed 2026-12-13: the SEF plugin lookup leaves database validation unchanged.
  { kind: 'model', version: '6.2.3-dev', sha256: '7ef74a74c2aa72e3899517fd6542b158c96a969919904e3e84a12603b80f3862',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  // Reviewed 2026-12-13: both files only removed PHPCS comments around the _JEXEC guard.
  { kind: 'model', version: '6.3.0-alpha2-dev', sha256: '96b2a60919c7905bfc5f62aa49d2dd66914448907c444afa7ed58b21725eeaa5',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  { kind: 'console', version: '6.3.0-alpha2-dev', sha256: '8ce091913e770c702e6ceba401b1ff6137984b69d5fa5ea511ee53a90b6fa759',
    connection: "$db = (new DatabaseFactory())->getDriver($settings['driver'], $settings);" },
  // Reviewed 2026-12-27: the SEF plugin lookup was merged into 7.0. The 6.2 and 6.3
  // branches set its @since version. All three retain the reviewed database checks.
  { kind: 'model', version: '7.0.0-alpha1-dev', sha256: '327009ad45ebd89a26a5f4bcf87037e5a3aa8e45f638aebf2f2eaffda5b9513e',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  { kind: 'model', version: '6.3.0-alpha3-dev', sha256: 'a36d19780b455849324a3e99264f77036bfb860059f71be84871e46588ddecc0',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  { kind: 'model', version: '6.2.3-rc2-dev', sha256: '3852b6e3f6426b81801fb6973116ef9875d9a135a07b9de6416920f82961c603',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
  // Reviewed 2026-12-28: test mail now reports template overrides. Database validation is unchanged.
  { kind: 'model', version: '6.3.0-alpha3-dev', sha256: '4b66df2edc5177f69751f532f26f644737d403361b0b6cf326c417ff8ddfbd37',
    connection: "$revisedDbo = (new DatabaseFactory())->getDriver($options['driver'], $options);" },
];
const marker = '// Rocket managed browser database validation.';
const encoder = new TextEncoder();
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
function original(reference) {
  return `            ${reference.connection}\n            ${reference.kind === 'console' ? '$db' : '$revisedDbo'}->getVersion();`;
}
function previousReplacement(reference) {
  const data = reference.kind === 'console' ? '$options' : '$data';
  const database = reference.kind === 'console' ? '$db' : '$revisedDbo';
  const driver = reference.kind === 'console' ? '\\Joomla\\CMS\\Factory::getContainer()->get(\\Joomla\\Database\\DatabaseInterface::class)' : '$this->getDatabase()';
  return `            ${marker}
            if (\\extension_loaded('pdo_mariadb_wasm')) {
                $managed = new \\JConfig();
                foreach (['dbtype', 'host', 'user', 'password', 'db', 'dbprefix', 'dbencryption',
                    'dbsslverifyservercert', 'dbsslkey', 'dbsslcert', 'dbsslca', 'dbsslcipher',
                    'session_handler', 'session_filesystem_path'] as $field) {
                    $expected = $managed->$field ?? '';
                    if (array_key_exists($field, ${data}) && ${data}[$field] != $expected) {
                        throw new \\RuntimeException('The browser manages the database and session settings. Export the site to change them on another server.');
                    }
                    ${data}[$field] = $expected;
                }
                ${database} = ${driver};
                ${database}->getVersion();
            } else {
                ${reference.connection}
                ${database}->getVersion();
            }`;
}

function replacement(reference) {
  const data = reference.kind === 'console' ? '$options' : '$data';
  return `            ${marker}
            if (\\extension_loaded('pdo_mariadb_wasm')) {
                $managed = new \\JConfig();
                foreach (['dbtype', 'host', 'user', 'password', 'db', 'dbprefix', 'dbencryption',
                    'dbsslverifyservercert', 'dbsslkey', 'dbsslcert', 'dbsslca', 'dbsslcipher',
                    'session_handler', 'session_filesystem_path'] as $field) {
                    $expected = $managed->$field ?? '';
                    if (array_key_exists($field, ${data}) && ${data}[$field] != $expected) {
                        throw new \\RuntimeException('The browser manages the database and session settings. Export the site to change them on another server.');
                    }
                    ${data}[$field] = $expected;
                }
            }
${original(reference)}`;
}

/** Protect browser-owned connection settings while preserving Joomla's own connection validation. */
export async function managedDatabaseSource(source, version, kind = 'model') {
  const reviewed = REFERENCES.filter(item => item.kind === kind);
  // Nightly labels are reused for different source snapshots. Keep accepting
  // previously reviewed snapshots of a -dev label after reviewing a newer one.
  const exact = String(version).endsWith('-dev') ? [] : reviewed.filter(item => item.version === version);
  // A new Joomla release can reuse an existing adapter only when the *entire*
  // source file is byte-for-byte identical to a reviewed reference. This lets
  // unchanged development snapshots use the guard without weakening it to a
  // best-effort text match. For a pinned release, keep its exact reference.
  const stable = /^(\d+)\.\d+\.\d+$/.exec(version);
  const sameMajor = stable ? reviewed.filter(item => item.version.split('.')[0] === stable[1]) : [];
  const candidates = exact.length ? exact : sameMajor.length ? sameMajor : reviewed;
  const hasMarker = source.includes(marker);
  const sourceDigest = hasMarker ? null : await digest(source);
  for (const reference of candidates) {
    const before = original(reference);
    const after = replacement(reference);
    const previous = previousReplacement(reference);
    if (hasMarker) {
      if (source.includes(previous) && await digest(source.replace(previous, before)) === reference.sha256) {
        return { source: source.replace(previous, after), changed: true, sourceSha256: reference.sha256 };
      }
      if (source.includes(after) && await digest(source.replace(after, before)) === reference.sha256) {
        return { source, changed: false, sourceSha256: reference.sha256 };
      }
    } else if (sourceDigest === reference.sha256 && source.split(before).length === 2) {
      return { source: source.replace(before, after), changed: true, sourceSha256: reference.sha256 };
    }
  }
  const sha256 = sourceDigest ?? await digest(source);
  throw new Error(`Joomla ${version} ${PATHS[kind] ?? kind} does not match a reviewed source checksum (SHA-256 ${sha256}). Review the source before adapting it.`);
}

export async function ensureManagedDatabaseConfiguration(runtime, version) {
  const prepared = [];
  for (const [kind, relative] of Object.entries(PATHS)) {
    const path = (runtime.documentRoot ?? '/persist/www') + relative;
    const data = await runtime.fs.readFile(path);
    const source = typeof data === 'string' ? data : new TextDecoder('utf-8', { fatal: true }).decode(data);
    prepared.push({ path, ...await managedDatabaseSource(source, version, kind) });
  }
  // Verify every affected source before changing either file.
  for (const result of prepared) if (result.changed) await runtime.fs.writeFile(result.path, result.source);
  return { managedDatabase: true, sources: prepared.map(({ path, sourceSha256 }) => ({ path, sourceSha256 })) };
}
