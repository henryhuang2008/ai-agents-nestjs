# Log4j remediation runbook

For CVE-2021-44228, identify applications that include log4j-core. Confirm the effective version in the deployed artifact and its transitive dependencies.

Upgrade to a vendor supported patched release. If immediate upgrade is unavailable, apply an approved temporary mitigation and schedule the upgrade. Restart the affected service, verify the effective dependency version, and retain deployment evidence.
