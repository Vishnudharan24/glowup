# Glowup

Take a before and an after shot of your localhost page, lined up exactly and joined into one image for your pull request or post.

<!-- Replace the next line with a real image, using a full https:// address:
![Before and after shots of a page, side by side](https://...) -->
**[ Before/after image goes here ]**

## How to use it

1. Press **Ctrl+Alt+G** (**Cmd+Alt+G** on Mac) and enter your page's address. It opens in a separate Chrome window, where you can log in, scroll or open a menu.
2. Press the shortcut again to save the "before".
3. Change your code and press it once more. The finished image opens in VS Code, ready to copy or save.

The shortcut works in VS Code and in that Chrome window. You can also click **Capture Before** in the status bar.

If the "after" isn't right, choose **Retake After**. To drop a saved "before", run **Glowup: Start Over**. To open a different page, run **Glowup: Open Page**.

You need Chrome, or Edge or Brave with the setting below. There is nothing else to install.

## Settings

| Setting | What it does | Default |
| --- | --- | --- |
| `glowup.chromePath` | Path to Chrome, Edge or Brave. Empty means the installed Chrome. | empty |
| `glowup.showTag` | Shows a small "made with Glowup" tag on the image. | on |

## Privacy

Nothing leaves your machine. Glowup has no server, account, analytics or tracking. It uses its own Chrome profile, stored in VS Code's folder for this extension, and never touches your normal one.

## Known limits

- Google sign-in may refuse to work in the controlled Chrome window. Use another way to log in to your app if it has one.
- If your project has no hot reload, Glowup reloads the page for the "after", which closes open menus and clears forms. **Retake After** always reloads.
- Animations, clocks and other moving content can differ between the two shots. On such pages Glowup can't tell that your change hasn't loaded, so reload the page yourself first.
- Shots are always 1280x800 and show only the visible part of the page.
- Reloading or closing VS Code clears a saved "before".
- On a Mac, GitLens also uses Cmd+Alt+G. If they clash, change either one in VS Code's Keyboard Shortcuts. Inside the Chrome window the shortcut stays the same.

## License

MIT
