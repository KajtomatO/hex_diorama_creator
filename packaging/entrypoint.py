"""PyInstaller entry point for the packaged Hex Diorama Creator.

A thin wrapper so the frozen build has a concrete script to launch; all real work
lives in :func:`hexdio.app.main`.
"""

import sys

from hexdio.app import main

if __name__ == "__main__":
    sys.exit(main())
