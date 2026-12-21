---
trigger: always_on
---

# Commit Message Rule

**Description:** Always provide commit messages after successfully writing or updating any code for git commits, most especially when you didn't commit the codes yourself.

## General Rules

- **Be Descriptive:** The commit message should clearly describe the changes made.
- **Be Concise:** Keep the message short but informative.
- **Be Specific:** Mention the files changed and the nature of the changes.

## Examples

### ✅ Good Commit Messages

```
feat: add user authentication module

- Implemented login, logout, and registration endpoints.
- Added JWT-based authentication for secure API access.
- Created password hashing and validation logic.
```

```
fix: resolve null pointer exception in payment gateway

- Fixed issue where null response from payment provider was not handled.
- Added proper error handling and fallback mechanisms.
- Updated documentation with API response expectations.
```

```
docs: update API documentation for user management

- Documented all user-related endpoints with request/response examples.
- Updated Swagger/OpenAPI specifications.
- Added authentication and authorization guidelines.
```

### ❌ Bad Commit Messages

```
fix: bug fix

- Fixed bugs
```

```
update: code update

- Updated code
```

```
changes: some changes

- Made changes
```

## Guidelines

### Subject Line

- Capitalize the first letter.
- Use imperative mood (e.g., "Add", "Fix", "Update").
- Keep it under 50 characters.

### Body (Optional)

- Use the imperative mood.
- Explain *why* the changes were made, not just *what* was changed.
- Separate the subject from the body with a blank line.
- Keep each line under 72 characters.

## Trigger Conditions

Always provide a commit message when:

1. You have written new code.
2. You have updated existing code.
3. You have fixed a bug.
4. You have updated the documentation.
5. You are about to commit changes to the repository.

## Output Format

```
<type>: <short description>

[optional body describing changes]
```

Where:

- `<type>` can be one of: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `chore`, `build`, `ci`, `revert`
- `<short description>` is a concise summary of the changes

## Example Workflow

**You:** I've implemented the user authentication module with JWT-based authentication and password hashing.

**AI:**

```
feat: add user authentication module

- Implemented login, logout, and registration endpoints.
- Added JWT-based authentication for secure API access.
- Created password hashing and validation logic.
```

---
