#pragma once

#include <string>
#include <vector>

#include "tune/model/Project.h"

namespace tune
{
/** One state in the undo tree. */
struct UndoNode
{
    int id = 0;
    int parent = -1;
    std::string label;
    Project state;
    std::vector<int> children;
};

/**
    Tree-shaped undo history.

    Every commit appends a child to the current state and moves the cursor there.
    Undoing moves to the parent; committing after an undo creates a new branch
    while the old branch stays reachable, so an engineer can go back to a take
    they had abandoned. (A linear undo stack would have thrown it away.)
*/
class UndoHistory
{
public:
    explicit UndoHistory (Project initial, const std::string& initialLabel = "New project");

    const Project& current() const noexcept { return nodes_[(size_t) currentId_].state; }
    int currentId() const noexcept { return currentId_; }
    int count() const noexcept { return static_cast<int> (nodes_.size()); }

    /** Appends a new state under the current one and makes it current. */
    int commit (const std::string& label, Project state);

    bool canUndo() const noexcept;
    bool canRedo() const noexcept;
    bool undo();
    bool redo();

    /** Moves to any state in the history (a snapshot or an abandoned branch). */
    bool jumpTo (int id);

    /** Labels from the root to the current state. */
    std::vector<std::string> path() const;

    /** All states, oldest first. */
    const std::vector<UndoNode>& nodes() const noexcept { return nodes_; }

private:
    std::vector<UndoNode> nodes_;
    int currentId_ = 0;
};
} // namespace tune
