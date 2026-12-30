#include "TestHarness.h"
#include "tune/model/UndoHistory.h"

using namespace tune;

namespace
{
Project makeProject (const std::string& name)
{
    Project project;
    project.name = name;
    return project;
}
} // namespace

TEST (undo_linear_history)
{
    UndoHistory history (makeProject ("v0"), "New project");

    CHECK (! history.canUndo());
    CHECK (! history.canRedo());
    CHECK (history.current().name == "v0");

    history.commit ("Rename", makeProject ("v1"));
    history.commit ("Rename", makeProject ("v2"));

    CHECK (history.current().name == "v2");
    CHECK (history.count() == 3);
    CHECK (history.canUndo());
    CHECK (! history.canRedo());

    CHECK (history.undo());
    CHECK (history.current().name == "v1");
    CHECK (history.undo());
    CHECK (history.current().name == "v0");
    CHECK (! history.undo());

    CHECK (history.redo());
    CHECK (history.redo());
    CHECK (history.current().name == "v2");
    CHECK (! history.redo());
}

TEST (undo_branching_keeps_both_paths)
{
    UndoHistory history (makeProject ("v0"));
    const int first = history.commit ("Edit 1", makeProject ("v1"));
    history.commit ("Edit 2a", makeProject ("v2a"));

    CHECK (history.undo());
    CHECK (history.current().name == "v1");

    // Committing after an undo branches: the abandoned state stays reachable.
    const int branch = history.commit ("Edit 2b", makeProject ("v2b"));
    CHECK (history.current().name == "v2b");
    CHECK (history.count() == 4);
    CHECK (history.nodes()[0].children.size() == 1);

    CHECK (history.jumpTo (first));
    CHECK (history.current().name == "v1");
    CHECK (history.nodes()[(size_t) first].children.size() == 2);

    CHECK (history.jumpTo (branch));
    CHECK (history.current().name == "v2b");
    CHECK (! history.jumpTo (999));
}

TEST (undo_path_labels)
{
    UndoHistory history (makeProject ("v0"), "New project");
    history.commit ("Add track", makeProject ("v1"));
    history.commit ("Trim clip", makeProject ("v2"));

    const auto labels = history.path();
    CHECK (labels.size() == 3);
    if (labels.size() == 3)
    {
        CHECK (labels[0] == "New project");
        CHECK (labels[1] == "Add track");
        CHECK (labels[2] == "Trim clip");
    }
}
