pipeline {
    agent any
    tools { nodejs 'node20' }
    environment {
        ARTIFACT = "vprofile-v${env.BUILD_ID}.tar.gz"
    }
    stages {
        stage('Install') {
            steps { dir('app') { sh 'npm ci' } }
        }
        stage('Lint') {
            steps { dir('app') { sh 'npm run lint' } }
        }
        stage('Test') {
            steps { dir('app') { sh 'npm test' } }
        }
        stage('Package') {
            steps {
                dir('app') {
                    sh 'npm ci --omit=dev'
                    sh "tar -czf ../${ARTIFACT} --exclude=test --exclude=scripts ."
                }
            }
        }
        stage('Archive') {
            steps { archiveArtifacts artifacts: 'vprofile-v*.tar.gz', fingerprint: true }
        }
    }
}
