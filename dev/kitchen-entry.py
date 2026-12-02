import multiprocessing
import os

if __name__ == "__main__":
    multiprocessing.freeze_support()
    # Reserve the original stdout for parent messages before any kitchen library can write to it.
    with os.fdopen(os.dup(1), "wb") as output:
        os.dup2(2, 1)
        secret = os.environ.pop("MEALIE_HOST_KEY").encode("ascii")

        from mealie.app import app
        from mealie.services.nimi_kitchen import serve_kitchen

        serve_kitchen(app, output, secret)
