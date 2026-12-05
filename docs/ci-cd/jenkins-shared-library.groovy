// Jenkins shared library example — record pipeline runs to FeaturePulse.
def call(Map cfg = [:]) {
    def api = cfg.api ?: env.FEATUREPULSE_API
    def token = cfg.token ?: env.FEATUREPULSE_TOKEN
    def projectId = cfg.projectId ?: env.FEATUREPULSE_PROJECT_ID

    def record = { status, stage ->
        def payload = groovy.json.JsonOutput.toJson([
            provider: 'jenkins',
            status   : status,
            stage    : stage,
            commitSha: env.GIT_COMMIT,
            branch   : env.BRANCH_NAME,
            url      : env.BUILD_URL
        ])
        sh """
            curl -sf -X POST "${api}/api/cicd/projects/${projectId}/pipeline-runs" \
              -H "Authorization: Bearer ${token}" \
              -H "Content-Type: application/json" \
              -d '${payload}' || true
        """
    }

    record(status: 'RUNNING', stage: 'build')
    try {
        // ... build steps ...
        record(status: 'SUCCESS', stage: 'deploy')
    } catch (e) {
        record(status: 'FAILURE', stage: 'deploy')
        throw e
    }
}
