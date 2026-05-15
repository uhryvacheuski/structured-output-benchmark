# Security Policy

## Reporting a Vulnerability

This project does not handle user credentials beyond reading API keys from environment variables. However, if you discover a security issue (e.g. a dependency with a known CVE, an injection vector in pair parsing), please report it privately:

**Email:** wladyslaw.grywaczewski@gmail.com

Please include:
- A description of the vulnerability and its impact
- Steps to reproduce
- Any suggested fix

You will receive a response within 7 days. Please do not open a public GitHub issue for security vulnerabilities until a fix has been released.

## API Keys

API keys are read from environment variables or a `.env` file. The `.env` file is listed in `.gitignore` and must never be committed. The repository contains only `.env.example` with empty placeholder values.
