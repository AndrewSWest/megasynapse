#!/usr/bin/env python3
"""
Script to resolve all review comment threads on a PR for the current branch.
Uses GitHub's GraphQL API since resolving threads is not available in REST API.
"""

import os
import subprocess
import requests


def get_current_branch():
    """Get the current git branch name"""
    result = subprocess.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
                            capture_output=True,
                            text=True)
    return result.stdout.strip()


def get_repo_info():
    """Get the repository owner and name from git remote"""
    result = subprocess.run(['git', 'config', '--get', 'remote.origin.url'],
                            capture_output=True,
                            text=True)
    url = result.stdout.strip()

    if url.startswith('git@'):
        parts = url.split(':')[1].replace('.git', '').split('/')
    else:
        parts = url.replace('.git', '').split('/')[-2:]

    return parts[0], parts[1]


def get_token():
    """Get GitHub token from environment"""
    token = os.getenv('GITHUB_PR_TOKEN')
    if not token:
        print("Error: GITHUB_PR_TOKEN environment variable not set")
        return None
    return token


def find_pr_for_branch(owner, repo, branch, token):
    """Find the PR number for the given branch using REST API"""
    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    url = f'https://api.github.com/repos/{owner}/{repo}/pulls?state=open'
    response = requests.get(url, headers=headers)
    
    if response.status_code == 404:
        print(f"Repository not found: {owner}/{repo}")
        return None
    
    response.raise_for_status()
    
    all_prs = response.json()
    prs = [pr for pr in all_prs if pr['head']['ref'] == branch]
    
    if not prs:
        print(f"No open PR found for branch '{branch}'")
        return None

    pr = prs[0]
    print(f"Found PR #{pr['number']}: {pr['title']}")
    return pr['number']


def get_review_threads(owner, repo, pr_number, token):
    """Fetch all review threads for a PR using GraphQL"""
    query = """
    query($owner: String!, $repo: String!, $pr: Int!, $cursor: String) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $pr) {
          reviewThreads(first: 100, after: $cursor) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
              isResolved
              isOutdated
              comments(first: 1) {
                nodes {
                  body
                  author {
                    login
                  }
                  path
                }
              }
            }
          }
        }
      }
    }
    """
    
    headers = {
        'Authorization': f'bearer {token}',
        'Content-Type': 'application/json'
    }
    
    all_threads = []
    cursor = None
    
    while True:
        variables = {
            'owner': owner,
            'repo': repo,
            'pr': pr_number,
            'cursor': cursor
        }
        
        response = requests.post(
            'https://api.github.com/graphql',
            headers=headers,
            json={'query': query, 'variables': variables}
        )
        
        if response.status_code != 200:
            print(f"GraphQL request failed: {response.status_code}")
            print(response.text)
            return None
        
        data = response.json()
        
        if 'errors' in data:
            print(f"GraphQL errors: {data['errors']}")
            return None
        
        threads_data = data['data']['repository']['pullRequest']['reviewThreads']
        all_threads.extend(threads_data['nodes'])
        
        if not threads_data['pageInfo']['hasNextPage']:
            break
        cursor = threads_data['pageInfo']['endCursor']
    
    return all_threads


def resolve_thread(thread_id, token):
    """Resolve a single review thread using GraphQL mutation"""
    mutation = """
    mutation($threadId: ID!) {
      resolveReviewThread(input: {threadId: $threadId}) {
        thread {
          id
          isResolved
        }
      }
    }
    """
    
    headers = {
        'Authorization': f'bearer {token}',
        'Content-Type': 'application/json'
    }
    
    response = requests.post(
        'https://api.github.com/graphql',
        headers=headers,
        json={'query': mutation, 'variables': {'threadId': thread_id}}
    )
    
    if response.status_code != 200:
        return False, f"Request failed: {response.status_code}"
    
    data = response.json()
    
    if 'errors' in data:
        return False, str(data['errors'])
    
    return True, None


def main():
    branch = get_current_branch()
    owner, repo = get_repo_info()

    print(f"Branch: {branch}")
    print(f"Repo: {owner}/{repo}")
    print()

    token = get_token()
    if not token:
        return

    pr_number = find_pr_for_branch(owner, repo, branch, token)
    if not pr_number:
        return

    print(f"\nFetching review threads for PR #{pr_number}...")
    threads = get_review_threads(owner, repo, pr_number, token)
    
    if threads is None:
        print("Failed to fetch review threads")
        return
    
    unresolved = [t for t in threads if not t['isResolved']]
    
    if not unresolved:
        print("No unresolved review threads found.")
        return
    
    print(f"Found {len(unresolved)} unresolved thread(s)")
    print()
    
    resolved_count = 0
    failed_count = 0
    
    for thread in unresolved:
        thread_id = thread['id']
        comments = thread['comments']['nodes']
        
        if comments:
            comment = comments[0]
            author = comment['author']['login'] if comment['author'] else 'unknown'
            path = comment.get('path', 'N/A')
            body_preview = comment['body'][:50] + '...' if len(comment['body']) > 50 else comment['body']
            print(f"  Resolving: {path} by @{author}")
            print(f"    \"{body_preview}\"")
        
        success, error = resolve_thread(thread_id, token)
        
        if success:
            print(f"    -> Resolved")
            resolved_count += 1
        else:
            print(f"    -> Failed: {error}")
            failed_count += 1
        print()
    
    print("=" * 60)
    print(f"Summary: {resolved_count} resolved, {failed_count} failed")


if __name__ == '__main__':
    main()
