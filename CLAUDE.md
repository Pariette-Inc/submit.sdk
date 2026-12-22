# submit.sdk

Rules live in the meta repo `Pariette-Inc/submitcms`, next to this repo.

@../submitcms/AGENTS.md
@../submitcms/submit.sdk/RULES.md

If `../submitcms/AGENTS.md` is missing:

- Session with a person: stop, give the command below and wait.
- Automated job (Janet, CI) or a contributor without access: go on with the docs and contracts in this repo, do not push or merge, and write in your summary that the workspace rules were not loaded.

```bash
git clone https://github.com/Pariette-Inc/submitcms.git ../submitcms && ../submitcms/install.sh
```
