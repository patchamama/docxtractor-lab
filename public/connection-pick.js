// Automatic choice for the Connection wizard. Shared by the browser and the tests.
// scans: [{ key, installs, textreader, ixRepositories }] with one entry per machine that was looked into.
export function pickAutomatic(scans) {
  const only = (matches) => (matches.length === 1 ? matches[0].key : null);
  return {
    // The only machine with a DocXtractor installation.
    dx: only(scans.filter((s) => s.installs > 0)),
    // The only machine with the Textreader and an ELO Indexserver.
    elo: only(scans.filter((s) => s.textreader && s.ixRepositories > 0)),
  };
}
