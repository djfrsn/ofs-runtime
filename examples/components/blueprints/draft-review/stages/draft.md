Make the change described by the plan. Keep to the files the plan names unless the
change cannot work without another one; if so, say which and why.

<choice name="test_policy" default="run_existing" description="How the change is verified.">
<when value="run_existing" description="Run the existing tests that cover the change.">
- Run the tests that cover the files you changed and report the commands you ran.
</when>
<when value="add_tests" description="Add a test for every behaviour the change adds or fixes.">
- Add a test for each new or fixed behaviour, then run the affected tests.
</when>
<when value="none" description="Do not run tests in this stage.">
</when>
</choice>

<slot name="additional_instructions" description="Extra guidance for this stage."/>
