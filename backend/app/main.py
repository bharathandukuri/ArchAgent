from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import _build_workspace_response, router
from app.config import Settings, get_settings
from app.db.session import create_engine_and_sessionmaker, init_db
from app.runs.manager import RunManager


def create_app(settings: Settings | None = None) -> FastAPI:
    active_settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        engine, session_factory = create_engine_and_sessionmaker(active_settings)
        app.state.settings = active_settings
        app.state.engine = engine
        app.state.session_factory = session_factory
        await init_db(engine)

        run_manager = RunManager(
            session_factory=session_factory,
            settings=active_settings,
            workspace_builder=_build_workspace_response,
        )
        app.state.run_manager = run_manager
        await run_manager.start()
        try:
            yield
        finally:
            await run_manager.stop()
            await engine.dispose()

    app = FastAPI(
        title="ArchAgent Studio API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()
