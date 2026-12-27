from app.compilers.markdown_compiler import compile_markdown_doc
from app.compilers.mermaid_erd import compile_erd_mermaid
from app.compilers.mermaid_hld import compile_hld_mermaid
from app.compilers.mermaid_sequence import compile_sequence_mermaid
from app.compilers.openapi_compiler import compile_openapi_yaml
from app.compilers.sql_compiler import compile_sql_ddl
from app.schemas.diff import SpecDiff
from app.schemas.spec import ArchitectureSpec, CompiledArtifacts


def compile_all(spec: ArchitectureSpec, highlight: SpecDiff | None = None) -> CompiledArtifacts:
    """Deterministically compile all output artifacts from canonical ArchitectureSpec."""
    nodes_by_id = {n.id: n for n in spec.hld.nodes}
    hld_mermaid = compile_hld_mermaid(spec.hld, highlight=highlight)
    erd_mermaid = compile_erd_mermaid(spec.erd)
    sequence_diagrams = [
        compile_sequence_mermaid(flow, nodes_by_id=nodes_by_id)
        for flow in spec.lld.sequence_flows
    ]
    sql_ddl = compile_sql_ddl(spec.erd)
    openapi_yaml = compile_openapi_yaml(spec.title, spec.summary, spec.api)

    base_artifacts = CompiledArtifacts(
        hld_mermaid=hld_mermaid,
        erd_mermaid=erd_mermaid,
        sequence_diagrams=sequence_diagrams,
        sql_ddl=sql_ddl,
        openapi_yaml=openapi_yaml,
        markdown_doc="",
    )
    markdown_doc = compile_markdown_doc(spec, base_artifacts)
    return base_artifacts.model_copy(update={"markdown_doc": markdown_doc})
