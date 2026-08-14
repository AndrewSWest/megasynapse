#!/usr/bin/env python3
"""
Resolve all review comment threads on the PR for the current branch.

Uses the GitHub GraphQL API to find and resolve all review threads.
Requires GITHUB_PR_TOKEN environment variable with repo access.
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

    # Handle both HTTPS and SSH URLs
    if url.startswith('git@'):
        # git@github.com:owner/repo.git
        parts = url.split(':')[1].replace('.git', '').split('/')
    else:
        # https://github.com/owner/repo.git
        parts = url.replace('.git', '').split('/')[-2:]

    return parts[0], parts[1]


def get_pr_number(owner, repo, branch, headers):
    """Get the PR number for the given branch"""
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
    """Fetch all review threads using GraphQL API"""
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
            json={'query': query, 'variables': variables},
            headers=headers
        )
        response.raise_for_status()
        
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
        json={'query': mutation, 'variables': {'threadId': thread_id}},
        headers=headers
    )
    response.raise_for_status()
    
    data = response.json()
    
    if 'errors' in data:
        return False, data['errors']
    
    return True, None


def main():
    token = os.getenv('GITHUB_PR_TOKEN')
    if not token:
        print("Error: GITHUB_PR_TOKEN environment variable not set")
        print("Set it with: export GITHUB_PR_TOKEN=your_token_here")
        return

    branch = get_current_branch()
    owner, repo = get_repo_info()

    print(f"Branch: {branch}")
    print(f"Repo: {owner}/{repo}")
    print()

    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    pr_number = get_pr_number(owner, repo, branch, headers)
    if pr_number is None:
        return

    print(f"\nFetching review threads...")
    threads = get_review_threads(owner, repo, pr_number, token)
    
    if threads is None:
        print("Failed to fetch review threads")
        return

    unresolved = [t for t in threads if not t['isResolved']]
    
    if not unresolved:
        print("No unresolved review threads found!")
        return

    print(f"Found {len(unresolved)} unresolved thread(s)")
    print()

    resolved_count = 0
    failed_count = 0

    for thread in unresolved:
        thread_id = thread['id']
        first_comment = thread['comments']['nodes'][0] if thread['comments']['nodes'] else None
        
        if first_comment:
            author = first_comment['author']['login'] if first_comment['author'] else 'unknown'
            body_preview = first_comment['body'][:50] + '...' if len(first_comment['body']) > 50 else first_comment['body']
            print(f"  Resolving: [{author}] {body_preview}")
        else:
            print(f"  Resolving thread: {thread_id[:20]}...")

        success, errors = resolve_thread(thread_id, token)
        
        if success:
            resolved_count += 1
            print(f"    ✓ Resolved")
        else:
            failed_count += 1
            print(f"    ✗ Failed: {errors}")

    print()
    print(f"Done! Resolved {resolved_count} thread(s), {failed_count} failed")


if __name__ == '__main__':
    main()
