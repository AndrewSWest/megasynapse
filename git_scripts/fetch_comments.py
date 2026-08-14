import os
import subprocess
import json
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


def fetch_pr_comments(owner, repo, branch):
    """Fetch PR comments for the given branch"""
    token = os.getenv('GITHUB_PR_TOKEN')
    if not token:
        print("Error: GITHUB_PR_TOKEN environment variable not set")
        print("Set it with: export GITHUB_PR_TOKEN=your_token_here")
        return None

    headers = {
        'Authorization': f'token {token}',
        'Accept': 'application/vnd.github.v3+json'
    }

    # Get all open PRs for this repo
    # Try without the head filter first to see all PRs
    url = f'https://api.github.com/repos/{owner}/{repo}/pulls?state=open'
    print(f"Fetching from: {url}")
    response = requests.get(url, headers=headers)
    
    if response.status_code == 404:
        print(f"Repository not found: {owner}/{repo}")
        print("This might be a private repository or the token doesn't have access.")
        return None
    
    response.raise_for_status()
    
    all_prs = response.json()
    
    # Filter for the current branch
    prs = [pr for pr in all_prs if pr['head']['ref'] == branch]
    
    if not prs:
        print(f"No open PR found for branch '{branch}'")
        return None

    pr = prs[0]
    pr_number = pr['number']
    print(f"Found PR #{pr_number}: {pr['title']}")

    # Fetch all types of comments for this PR
    all_comments = {
        'issue_comments': [],
        'review_comments': [],
        'reviews': []
    }
    
    # 1. Issue comments (conversation comments)
    url = f'https://api.github.com/repos/{owner}/{repo}/issues/{pr_number}/comments'
    response = requests.get(url, headers=headers)
    response.raise_for_status()
    all_comments['issue_comments'] = response.json()
    
    # 2. Review comments (inline code comments)
    url = f'https://api.github.com/repos/{owner}/{repo}/pulls/{pr_number}/comments'
    response = requests.get(url, headers=headers)
    response.raise_for_status()
    all_comments['review_comments'] = response.json()
    
    # 3. Reviews (PR reviews with optional body text)
    url = f'https://api.github.com/repos/{owner}/{repo}/pulls/{pr_number}/reviews'
    response = requests.get(url, headers=headers)
    response.raise_for_status()
    all_comments['reviews'] = response.json()

    return all_comments, pr


def format_comments(all_comments, pr):
    """Format comments as readable text"""
    output = []
    output.append(f"PR #{pr['number']}: {pr['title']}")
    output.append(f"Target: {pr['base']['ref']}")
    output.append(f"Author: {pr['user']['login']}")
    output.append("=" * 80)
    output.append("")
    
    total = (len(all_comments['issue_comments']) + 
             len(all_comments['review_comments']) + 
             len(all_comments['reviews']))
    
    if total == 0:
        output.append("No comments on this PR")
        return "\n".join(output)
    
    output.append(f"Total: {total} comments ({len(all_comments['issue_comments'])} conversation, "
                  f"{len(all_comments['review_comments'])} code review, {len(all_comments['reviews'])} reviews)")
    output.append("")
    
    # Issue comments (conversation)
    if all_comments['issue_comments']:
        output.append("\n" + "=" * 80)
        output.append("CONVERSATION COMMENTS")
        output.append("=" * 80)
        for comment in all_comments['issue_comments']:
            output.append("")
            output.append(f"**{comment['user']['login']}** - {comment['created_at']}")
            output.append(comment['body'])
            output.append("-" * 80)
    
    # Review comments (inline code comments)
    if all_comments['review_comments']:
        output.append("\n" + "=" * 80)
        output.append("CODE REVIEW COMMENTS")
        output.append("=" * 80)
        for comment in all_comments['review_comments']:
            output.append("")
            output.append(f"**{comment['user']['login']}** - {comment['created_at']}")
            output.append(f"File: {comment['path']}")
            if comment.get('line'):
                output.append(f"Line: {comment['line']}")
            output.append("")
            output.append(comment['body'])
            output.append("-" * 80)
    
    # Reviews
    if all_comments['reviews']:
        output.append("\n" + "=" * 80)
        output.append("PR REVIEWS")
        output.append("=" * 80)
        for review in all_comments['reviews']:
            if review.get('body'):  # Only show reviews with body text
                output.append("")
                output.append(f"**{review['user']['login']}** - {review['submitted_at']}")
                output.append(f"State: {review['state']}")
                output.append("")
                output.append(review['body'])
                output.append("-" * 80)

    return "\n".join(output)


def main():
    branch = get_current_branch()
    owner, repo = get_repo_info()

    print(f"Branch: {branch}")
    print(f"Repo: {owner}/{repo}")
    print()

    try:
        result = fetch_pr_comments(owner, repo, branch)
        if result is not None:
            comments, pr = result
            formatted = format_comments(comments, pr)
            print(formatted)

            # Also save to file
            with open('pr_comments.txt', 'w') as f:
                f.write(formatted)
            print("\nComments saved to pr_comments.txt")
    except Exception as e:
        print(f"Error: {e}")


if __name__ == '__main__':
    main()
